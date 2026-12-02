export interface AiProviderPreset {
  id: string;
  label: string;
  description: string;
  url: string;
  hostHint: string;
  method: string;
  extractPath: string;
  responseFormat: 'auto' | 'json' | 'markdown' | 'text';
  streamEnabled?: boolean;
  headers?: Array<{ key: string; value: string }>;
  body: Record<string, any>;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    description: 'Local chat API · extracts message.content',
    url: 'http://localhost:11434/api/chat',
    hostHint: 'localhost:11434',
    method: 'POST',
    extractPath: 'message.content',
    responseFormat: 'markdown',
    streamEnabled: false,
    headers: [{ key: 'Content-Type', value: 'application/json' }],
    body: {
      model: 'gemma4:e2b',
      messages: [{ role: 'user', content: 'Why is the sky blue?' }],
      stream: false,
    },
  },
  {
    id: 'openai',
    label: 'OpenAI',
    description: 'Chat Completions · extracts choices[0].message.content',
    url: 'https://api.openai.com/v1/chat/completions',
    hostHint: 'api.openai.com',
    method: 'POST',
    extractPath: 'choices[0].message.content',
    responseFormat: 'markdown',
    streamEnabled: false,
    headers: [
      { key: 'Content-Type', value: 'application/json' },
      { key: 'Authorization', value: 'Bearer {{OPENAI_API_KEY}}' },
    ],
    body: {
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Why is the sky blue?' }],
      stream: false,
    },
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    description: 'Messages API · extracts content[0].text',
    url: 'https://api.anthropic.com/v1/messages',
    hostHint: 'api.anthropic.com',
    method: 'POST',
    extractPath: 'content[0].text',
    responseFormat: 'markdown',
    headers: [
      { key: 'Content-Type', value: 'application/json' },
      { key: 'x-api-key', value: '{{ANTHROPIC_API_KEY}}' },
      { key: 'anthropic-version', value: '2023-06-01' },
    ],
    body: {
      model: 'claude-3-5-sonnet-latest',
      max_tokens: 1024,
      messages: [{ role: 'user', content: 'Why is the sky blue?' }],
    },
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    description: 'GenerateContent · extracts candidates[0].content.parts[0].text',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    hostHint: 'generativelanguage.googleapis.com',
    method: 'POST',
    extractPath: 'candidates[0].content.parts[0].text',
    responseFormat: 'markdown',
    headers: [
      { key: 'Content-Type', value: 'application/json' },
      { key: 'x-goog-api-key', value: '{{GEMINI_API_KEY}}' },
    ],
    body: {
      contents: [{ parts: [{ text: 'Why is the sky blue?' }] }],
    },
  },
];
