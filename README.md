# Luís Trindade — Site profissional

Landing page profissional para a marca pessoal de Luís Trindade, com foco em dashboards, CRMs e automação de processos.

## Stack
- Next.js (App Router)
- React
- TypeScript
- Tailwind CSS
- Lucide React
- Google Fonts via `next/font`
- APIs nativas de IntersectionObserver/scroll para microinterações, sem dependência adicional de animação

## Rodar localmente

```bash
npm install
npm run dev
```

Abra `http://localhost:3000`.

## Autoatendimento pelo WhatsApp

O endpoint `POST /api/webhooks/whatsapp` recebe mensagens da WhatsApp Business Platform (Cloud API). Ele pede consentimento, coleta nome, empresa e interesse (CRM/Dashboard), responde dúvidas de escopo com Gemini e pausa o bot quando o cliente pede atendimento humano. Os leads ficam disponíveis por até 90 dias em `GET /api/whatsapp/leads` com o segredo configurado em `WHATSAPP_OWNER_SECRET`.

Para ativar, configure as variáveis de `.env.example` no ambiente de hospedagem, crie uma base Redis REST gratuita no Upstash e conecte um número elegível à WhatsApp Business Platform da Meta. Na configuração de Webhooks da Meta, use a URL pública `https://SEU-DOMINIO/api/webhooks/whatsapp`, o mesmo `WHATSAPP_WEBHOOK_VERIFY_TOKEN` e assine o campo `messages`. Configure os tokens e o segredo do app da Meta, o ID do número, a versão atual da Graph API e a chave do Google AI Studio no ambiente do servidor. Nunca exponha essas chaves no navegador.

O limite `WHATSAPP_MONTHLY_MESSAGE_LIMIT` conta apenas mensagens enviadas por este bot. A cota gratuita de mensagens de serviço da Meta é compartilhada com o número comercial; outras mensagens enviadas pelo mesmo número também podem consumir essa cota. Ajuste o limite para deixar margem e configure `WHATSAPP_BILLING_TIME_ZONE` para o fuso horário da conta WhatsApp Business. A Meta pode cobrar depois da franquia gratuita mensal, portanto não adicione um método de pagamento se a exigência for bloquear cobranças. O plano gratuito do Gemini informa que pode usar conteúdo enviado para melhorar produtos; o bot solicita consentimento e não envia ao Gemini o nome, a empresa, e-mails ou telefones identificados.

O pedido humano é salvo no endpoint protegido de leads e o bot para de responder automaticamente nessa conversa. Para o Luís continuar no mesmo número, a conta precisa oferecer coexistência da WhatsApp Business App com a Cloud API; sem isso, será necessário conectar uma caixa de entrada humana compatível. O endpoint de leads não envia notificação proativa ao proprietário.

## Motion / UX

O site possui:
- Smooth scroll entre âncoras.
- `scroll-margin-top` para compensar a navbar fixa.
- Reveal de seções e elementos ao entrar no viewport.
- Entrada escalonada de cards.
- Estado ativo da navegação conforme a seção visível.
- Indicador de progresso de leitura no topo.
- Microinterações em botões e cards.
- Suporte a `prefers-reduced-motion`.

## Direção de design

Paleta definida:
- #07111F
- #0D1B2A
- #1677FF
- #5EA2FF
- #F5F7FA
- #94A3B8
- #1E293B

Tipografia: Manrope (display) + Inter (interface/corpo).

