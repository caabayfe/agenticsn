// Text written into XML: the characters that would read as markup, as entities.
export const escapeXml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const escapeXmlAttribute = (text: string): string =>
  escapeXml(text).replaceAll('"', "&quot;");
