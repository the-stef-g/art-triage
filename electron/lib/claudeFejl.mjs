// Claudes fejl som en kort sætning i bundlinjen. Den fulde fejl skrives i
// loggen af den der kalder. Returnerer null, hvis fejlen ikke er en kendt
// fejl fra Claude, saa den vises som foer.
export function claudeFejl(err) {
  const tekst = `${err?.name || ''} ${err?.message || err || ''}`;
  const status = Number(err?.status ?? /\b(4\d\d|5\d\d)\b\s*\{/.exec(tekst)?.[1]);
  if (/credit balance/i.test(tekst)) {
    return 'Your Claude credit is used up. Add credit in the Claude Console.';
  }
  if (status === 401 || /authentication_error|invalid x-api-key/i.test(tekst)) {
    return 'Claude rejected your API key. Add a new one under Help > Claude API key.';
  }
  if (status === 403 || /permission_error/i.test(tekst)) {
    return 'Your Claude API key does not have access. Check it in the Claude Console.';
  }
  if (status === 429 || status === 529 || /rate_limit_error|overloaded_error/i.test(tekst)) {
    return 'Claude is busy right now. Try again in a minute.';
  }
  if (/APIConnectionError|Connection error|fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(tekst)
    && /anthropic|claude|APIConnection|Connection error/i.test(tekst)) {
    return 'No connection to Claude. Check the internet connection.';
  }
  return null;
}
