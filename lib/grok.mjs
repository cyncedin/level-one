// The caller supplies a plain JSON Schema and validates domain-specific invariants.
export async function generateJSON({ instructions, input, schema, signal }) {
  try {
    const key = process.env.XAI_API_KEY?.trim();
    if (!key) throw new Error();
    const timeout = AbortSignal.timeout(15_000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    requestSignal.throwIfAborted();
    const response = await fetch('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      signal: requestSignal,
      body: JSON.stringify({
        model: process.env.XAI_MODEL?.trim() || 'grok-4.7',
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content: typeof input === 'string' ? input : JSON.stringify(input) },
        ],
        response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema } },
      }),
    });
    if (!response.ok) throw new Error();
    const [choice] = (await response.json()).choices;
    if (choice.finish_reason !== 'stop' || choice.message.refusal) throw new Error();
    const result = JSON.parse(choice.message.content);
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error();
    return result;
  } catch {
    throw new Error('Generation unavailable');
  }
}
