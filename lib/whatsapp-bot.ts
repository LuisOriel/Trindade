import { createHmac, timingSafeEqual } from "node:crypto";

type RedisResponse<T> = { result?: T; error?: string };

export type Conversation = {
  step: "consent" | "name" | "company" | "product" | "faq" | "handoff";
  name?: string;
  company?: string;
  product?: string;
  updatedAt: string;
};

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

async function redis<T>(...command: (string | number)[]): Promise<T> {
  const response = await fetch(requiredEnv("UPSTASH_REDIS_REST_URL"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requiredEnv("UPSTASH_REDIS_REST_TOKEN")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });

  const payload = (await response.json()) as RedisResponse<T>;
  if (!response.ok || payload.error) throw new Error(payload.error ?? "Redis request failed");
  return payload.result as T;
}

export async function getConversation(phone: string) {
  const value = await redis<string | null>("GET", `wa:conversation:${phone}`);
  if (!value) return null;
  try {
    return JSON.parse(value) as Conversation;
  } catch {
    return null;
  }
}

export async function saveConversation(phone: string, state: Conversation) {
  state.updatedAt = new Date().toISOString();
  await redis("SET", `wa:conversation:${phone}`, JSON.stringify(state), "EX", 60 * 60 * 24 * 30);
}

export async function claimWebhookMessage(messageId: string) {
  const result = await redis<string | null>("SET", `wa:message:${messageId}`, "1", "NX", "EX", 60 * 60 * 24 * 7);
  return result === "OK";
}

export async function releaseWebhookMessage(messageId: string) {
  await redis("DEL", `wa:message:${messageId}`);
}

export async function saveLead(phone: string, state: Conversation) {
  await redis(
    "LPUSH",
    "wa:leads",
    JSON.stringify({ phone, name: state.name, company: state.company, product: state.product, createdAt: new Date().toISOString() }),
  );
  await redis("LTRIM", "wa:leads", 0, 99);
  await redis("EXPIRE", "wa:leads", 60 * 60 * 24 * 90);
}

export async function listLeads(limit: number) {
  const values = await redis<string[]>("LRANGE", "wa:leads", 0, limit - 1);
  return values.map((value) => JSON.parse(value) as Record<string, string | undefined>);
}

export function verifyMetaSignature(rawBody: string, signature: string | null) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !signature?.startsWith("sha256=")) return false;

  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`);
  const supplied = Buffer.from(signature);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

export async function sendWhatsAppText(to: string, message: string) {
  const billingTimeZone = requiredEnv("WHATSAPP_BILLING_TIME_ZONE");
  const monthParts = new Intl.DateTimeFormat("en", {
    timeZone: billingTimeZone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const month = `${monthParts.find((part) => part.type === "year")?.value}-${monthParts.find((part) => part.type === "month")?.value}`;
  const sentCount = await redis<number>("INCR", `wa:outbound:${month}`);
  const monthlyLimit = Number(process.env.WHATSAPP_MONTHLY_MESSAGE_LIMIT ?? "1000");

  // The free quota is shared by this number. Stop conservatively before sending
  // an API message that could exceed the configured monthly allowance.
  if (!Number.isInteger(monthlyLimit) || monthlyLimit < 1 || sentCount > monthlyLimit) {
    throw new Error("Monthly WhatsApp free-message limit reached; message was not sent");
  }

  const version = requiredEnv("WHATSAPP_GRAPH_API_VERSION");
  const phoneNumberId = requiredEnv("WHATSAPP_PHONE_NUMBER_ID");
  const response = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requiredEnv("WHATSAPP_ACCESS_TOKEN")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body: message.slice(0, 4000) },
    }),
    cache: "no-store",
  });

  if (!response.ok) throw new Error(`WhatsApp API returned ${response.status}: ${await response.text()}`);
}

const FAQ_CONTEXT = `Você é o assistente de pré-atendimento do Luís Trindade, em português do Brasil. Responda de forma simples e curta, usando somente os fatos abaixo. Não invente funcionalidades, prazos, garantias ou condições. Se faltar informação ou a pessoa pedir orçamento/contratação, diga que Luís confirma os detalhes no atendimento humano.

Dashboard Comercial: acompanhamento mensal publicado por R$ 249,90/mês; o escopo é alinhado antes da contratação. Implantação por projeto a partir de R$ 500,00, sujeita a orçamento conforme dados, processos e objetivos.
Sistema de Gestão Comercial (CRM): acompanhamento mensal publicado por R$ 478,20/mês, com escopo alinhado antes da contratação. Implantação por projeto a partir de R$ 1.500,00; integrações e personalizações podem alterar o orçamento.
Automação de Processos: manutenção mensal publicada por R$ 249,90/mês para automações implantadas. Automação sob medida a partir de R$ 699,90/mês; o valor final depende da complexidade, sistemas, licenças e custos de terceiros.
Não é uma compra automática pelo chat. O escopo, preço final e condições são apresentados para aprovação antes da contratação.

Responda em até 80 palavras. Não repita nem solicite nome, telefone ou empresa. Não afirme que um humano já foi notificado.`;

export async function answerFaq(question: string, state: Conversation) {
  let safeQuestion = question.slice(0, 1200);
  for (const personalDetail of [state.name, state.company]) {
    if (personalDetail && personalDetail.length > 1) {
      safeQuestion = safeQuestion.replace(new RegExp(escapeRegExp(personalDetail), "gi"), "[dado removido]");
    }
  }
  safeQuestion = safeQuestion.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[e-mail removido]");
  safeQuestion = safeQuestion.replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, "[telefone removido]");

  const apiKey = requiredEnv("GOOGLE_GEMINI_API_KEY");
  const model = process.env.GEMINI_MODEL ?? "gemini-3.8-flash";
  const url = new URL(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: FAQ_CONTEXT }] },
      contents: [{ role: "user", parts: [{ text: safeQuestion }] }],
      generationConfig: { maxOutputTokens: 180, temperature: 0.2 },
    }),
    cache: "no-store",
  });

  if (!response.ok) throw new Error(`Gemini API returned ${response.status}`);
  const payload = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const answer = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
  if (!answer) throw new Error("Gemini returned an empty answer");
  return answer;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

