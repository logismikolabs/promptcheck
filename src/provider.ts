export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionRequest {
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
}

export interface CompletionResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

export interface ChatProvider {
  name: string;
  complete(request: CompletionRequest): Promise<CompletionResult>;
}

export interface OpenAiCompatibleOptions {
  /** Base URL without the trailing slash, for example https://api.openai.com/v1 */
  baseUrl: string;
  apiKey: string;
  /** Inject a fetch implementation for tests. */
  fetchImpl?: typeof fetch;
}

interface ChatCompletionBody {
  choices?: Array<{ message?: { content?: unknown } }>;
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
}

/**
 * Provider for OpenAI-compatible /chat/completions endpoints (OpenAI,
 * gateways, and local servers that implement the same route).
 */
export function createOpenAiCompatibleProvider(options: OpenAiCompatibleOptions): ChatProvider {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = options.baseUrl.replace(/\/+$/, '');

  return {
    name: 'openai-compatible',
    async complete(request) {
      const started = Date.now();
      const body: Record<string, unknown> = {
        model: request.model,
        messages: request.messages,
      };
      if (request.maxTokens !== undefined) body.max_tokens = request.maxTokens;
      if (request.temperature !== undefined) body.temperature = request.temperature;

      const response = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${options.apiKey}`,
        },
        body: JSON.stringify(body),
      });
      const latencyMs = Date.now() - started;
      const raw = await response.text();

      if (!response.ok) {
        throw new Error(`provider returned HTTP ${response.status}: ${raw.slice(0, 200)}`);
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw) as unknown;
      } catch {
        throw new Error('provider returned invalid JSON');
      }

      const record = parsed as ChatCompletionBody;
      const text = record.choices?.[0]?.message?.content;
      if (typeof text !== 'string') {
        throw new Error('provider response has no choices[0].message.content');
      }
      const inputTokens = typeof record.usage?.prompt_tokens === 'number' ? record.usage.prompt_tokens : 0;
      const outputTokens = typeof record.usage?.completion_tokens === 'number' ? record.usage.completion_tokens : 0;

      return { text, inputTokens, outputTokens, latencyMs };
    },
  };
}
