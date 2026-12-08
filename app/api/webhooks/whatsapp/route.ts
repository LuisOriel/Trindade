import { NextRequest, NextResponse } from "next/server";
import {
  answerFaq,
  claimWebhookMessage,
  getConversation,
  releaseWebhookMessage,
  saveConversation,
  saveLead,
  sendWhatsAppText,
  verifyMetaSignature,
  type Conversation,
} from "@/lib/whatsapp-bot";

export const runtime = "nodejs";
export const maxDuration = 30;

function textFromMessage(message: Record<string, unknown>) {
  if (message.type === "text" && typeof message.text === "object" && message.text !== null) {
    const body = (message.text as { body?: unknown }).body;
    return typeof body === "string" ? body.trim() : "";
  }
  return "";
}

async function handleMessage(phone: string, messageId: string, text: string) {
  if (!(await claimWebhookMessage(messageId))) return;

  try {
    let state = await getConversation(phone);
    const normalized = text.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    if (/^(iniciar bot|recomecar|reiniciar)$/i.test(normalized)) {
      state = { step: "consent", updatedAt: new Date().toISOString() };
      await saveConversation(phone, state);
      await sendWhatsAppText(phone, "Olá! Sou o assistente virtual do Luís. Posso coletar seu nome, empresa e interesse e usar sua dúvida, sem esses dados, para gerar uma resposta com o Gemini (Google). No plano gratuito do Gemini, o Google pode usar o conteúdo enviado para melhorar seus produtos. Evite compartilhar informações confidenciais. Para continuar, responda SIM; para falar com uma pessoa, responda HUMANO.");
      return;
    }

    if (!state) {
      state = { step: "consent", updatedAt: new Date().toISOString() };
      await saveConversation(phone, state);
      await sendWhatsAppText(phone, "Olá! Sou o assistente virtual do Luís. Posso coletar seu nome, empresa e interesse e usar sua dúvida, sem esses dados, para gerar uma resposta com o Gemini (Google). No plano gratuito do Gemini, o Google pode usar o conteúdo enviado para melhorar seus produtos. Evite compartilhar informações confidenciais. Para continuar, responda SIM; para falar com uma pessoa, responda HUMANO.");
      return;
    }

    if (/\b(humano|pessoa|atendente|lu[ií]s|falar com algu[eé]m)\b/i.test(normalized)) {
      state.step = "handoff";
      await saveConversation(phone, state);
      await saveLead(phone, state);
      await sendWhatsAppText(phone, "Certo, registrei seu pedido de atendimento humano. O bot não enviará mais respostas automáticas nesta conversa. Continue por este mesmo número para falar com o Luís.");
      return;
    }

    if (state.step === "consent") {
      if (/^(sim|s|aceito|ok|pode)$/i.test(normalized)) {
        state.step = "name";
        await saveConversation(phone, state);
        await sendWhatsAppText(phone, "Obrigado. Qual é o seu nome?");
      } else if (/^(nao|n)$/i.test(normalized)) {
        state.step = "handoff";
        await saveConversation(phone, state);
        await saveLead(phone, state);
        await sendWhatsAppText(phone, "Tudo bem. Não vou enviar suas dúvidas ao Gemini. Seu pedido de atendimento humano foi registrado; continue por este mesmo número.");
      } else {
        await sendWhatsAppText(phone, "Para seguir com o assistente, responda SIM. Se preferir atendimento humano, responda HUMANO.");
      }
      return;
    }

    if (state.step === "name") {
      if (text.length < 2 || text.length > 100) {
        await sendWhatsAppText(phone, "Não consegui identificar seu nome. Pode me dizer seu nome?");
        return;
      }
      state.name = text;
      state.step = "company";
      await saveConversation(phone, state);
      await sendWhatsAppText(phone, "Obrigado! Qual é o nome da empresa ou razão social para a qual você busca a solução? Se ainda não tiver empresa, pode dizer isso.");
      return;
    }

    if (state.step === "company") {
      if (text.length < 2 || text.length > 160) {
        await sendWhatsAppText(phone, "Pode me informar o nome da empresa ou razão social? Se ainda não tiver, responda AINDA NÃO TENHO.");
        return;
      }
      state.company = text;
      state.step = "product";
      await saveConversation(phone, state);
      await sendWhatsAppText(phone, "Você procura um CRM, um Dashboard Comercial ou os dois? Responda CRM, DASHBOARD ou OS DOIS.");
      return;
    }

    if (state.step === "product") {
      if (/\b(os dois|ambos|crm e dashboard|crm e painel)\b/.test(normalized)) state.product = "CRM e Dashboard Comercial";
      else if (/\b(crm|sistema de gestao|gestao comercial)\b/.test(normalized)) state.product = "Sistema de Gestão Comercial (CRM)";
      else if (/\b(dashboard|painel|indicadores)\b/.test(normalized)) state.product = "Dashboard Comercial";

      if (!state.product) {
        await sendWhatsAppText(phone, "Para eu encaminhar corretamente, responda CRM, DASHBOARD ou OS DOIS.");
        return;
      }

      state.step = "faq";
      await saveConversation(phone, state);
      await sendWhatsAppText(phone, `Entendi: ${state.product}. Pode me perguntar como funciona. Vou responder dúvidas gerais; para avaliar escopo ou orçamento, diga HUMANO e o Luís assume por este número.`);
      return;
    }

    if (state.step === "faq") {
      if (!text) {
        await sendWhatsAppText(phone, "Por enquanto consigo responder dúvidas por texto. Pode escrever sua pergunta ou dizer HUMANO para pedir atendimento pessoal.");
        return;
      }
      try {
        const answer = await answerFaq(text, state);
        await saveConversation(phone, state);
        await sendWhatsAppText(phone, answer);
      } catch (error) {
        console.error("Gemini FAQ response failed", error);
        await sendWhatsAppText(phone, "Não consegui responder com segurança agora. Diga HUMANO para pedir atendimento pessoal.");
      }
      return;
    }

    if (state.step === "handoff") {
      if (/^(iniciar bot|recomecar|reiniciar)$/i.test(normalized)) return;
      return;
    }

    const fallback: Conversation = { step: "consent", updatedAt: new Date().toISOString() };
    await saveConversation(phone, fallback);
  } catch (error) {
    await releaseWebhookMessage(messageId).catch(() => undefined);
    throw error;
  }
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");

  if (mode === "subscribe" && token && token === process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }
  return new NextResponse("Webhook verification failed", { status: 403 });
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!verifyMetaSignature(rawBody, request.headers.get("x-hub-signature-256"))) {
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let payload: {
    entry?: Array<{
      changes?: Array<{
        value?: { messages?: Array<Record<string, unknown>> };
      }>;
    }>;
  };
  try {
    payload = JSON.parse(rawBody) as typeof payload;
  } catch {
    return new NextResponse("Invalid JSON", { status: 400 });
  }

  try {
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const message of change.value?.messages ?? []) {
          const phone = typeof message.from === "string" ? message.from : "";
          const messageId = typeof message.id === "string" ? message.id : "";
          if (!phone || !messageId) continue;
          await handleMessage(phone, messageId, textFromMessage(message));
        }
      }
    }
  } catch (error) {
    console.error("WhatsApp webhook processing failed", error);
    return new NextResponse("Webhook processing failed", { status: 500 });
  }

  return NextResponse.json({ received: true });
}

