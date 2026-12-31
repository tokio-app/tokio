import { SupportedLanguage } from "../types";

// What the API's own status codes mean
const STATUS_ERRORS: Record<number, string> = {
  1: "Authentication failed: The provided TikTok session ID is invalid or has expired. Please extract a fresh session cookie.",
  2: "Payload too large: The requested text exceeds the maximum allowed character limit for the TTS engine.",
  4: "Invalid configuration: The specified voice speaker ID is not recognized. Please verify you are using a supported voice code.",
  5: "Missing credentials: A TikTok session ID is required to use this endpoint, but none was provided.",
};

export const statusError = (statusCode: number) =>
  new Error(
    STATUS_ERRORS[statusCode] ??
      "An unexpected API error occurred while processing the TTS request.",
  );

const textReplacements: Record<
  SupportedLanguage,
  { plus: string; and: string }
> = {
  en: { plus: "plus", and: "and" },
  es: { plus: "mas", and: "y" },
};

export function prepareText(text: string, lang: string): string {
  const dictionary = textReplacements[lang] || { plus: "plus", and: "and" };
  return text
    .replace(/\+/g, dictionary.plus)
    .replace(/&/g, dictionary.and)
    .replace(/\s/g, "+");
}

export * from "./voices";
