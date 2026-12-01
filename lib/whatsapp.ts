const WHATSAPP_NUMBER = "5547999540767";

export function createCheckoutWhatsAppLink(service: string, offer: string, interest: string) {
  const url = new URL(`https://wa.me/${WHATSAPP_NUMBER}`);
  const message = [
    "Olá! Gostaria de solicitar informações e orçamento.",
    `Serviço: ${service}`,
    `Opção: ${offer}`,
    `Interesse: ${interest}`,
    "Origem: Checkout do site",
  ].join("\n");

  url.searchParams.set("text", message);
  return url.toString();
}
