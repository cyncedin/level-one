function modelFor(purpose) {
  const dialogue = purpose === 'dialogue';
  const override = dialogue ? process.env.XAI_DIALOGUE_MODEL : process.env.XAI_PLANNER_MODEL;
  return override?.trim() || process.env.XAI_MODEL?.trim() ||
    (dialogue ? 'grok-4.5' : 'grok-4.7');
}

// The caller supplies a plain JSON Schema and validates domain-specific invariants.
export async function generateJSON({ instructions, input, schema, signal }, purpose = 'planner') {
  try {
    const key = process.env.XAI_API_KEY?.trim();
    if (!key) throw new Error();
    const model = modelFor(purpose);
    const timeout = AbortSignal.timeout(15_000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    requestSignal.throwIfAborted();
    const response = await fetch('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      signal: requestSignal,
      body: JSON.stringify({
        model,
        // Older and non-reasoning overrides reject this parameter.
        ...(purpose === 'dialogue' && model === 'grok-4.5' && { reasoning_effort: 'minimal' }),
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
