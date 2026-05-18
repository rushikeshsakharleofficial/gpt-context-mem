import OpenAI from 'openai';
import { paths } from '../shared/paths.js';
import { readFileSync, existsSync } from 'node:fs';

export interface ObserverConfig {
  model: string;       // default 'gpt-4o-mini'
  max_tokens: number;  // default 2048
}

export class OpenAIProvider {
  private client: OpenAI;
  private config: ObserverConfig;

  constructor(config?: Partial<ObserverConfig>) {
    this.config = { model: 'gpt-4o-mini', max_tokens: 2048, ...config };

    // Load API key: env first, then ~/.gpt-context-mem/.env file
    let apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey && existsSync(paths.env)) {
      const envContent = readFileSync(paths.env, 'utf8');
      for (const line of envContent.split('\n')) {
        const [k, ...v] = line.split('=');
        if (k?.trim() === 'OPENAI_API_KEY') {
          apiKey = v.join('=').trim();
          break;
        }
      }
    }

    this.client = new OpenAI({ apiKey });
  }

  async generateObservation(prompt: string): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.config.model,
      max_tokens: this.config.max_tokens,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
    });
    return response.choices[0]?.message?.content ?? '';
  }

  async generateSummary(prompt: string): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: this.config.model,
      max_tokens: this.config.max_tokens,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.1,
    });
    return response.choices[0]?.message?.content ?? '';
  }
}
