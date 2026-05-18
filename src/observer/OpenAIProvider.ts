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
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const k = line.slice(0, eqIdx).trim();
        const v = line.slice(eqIdx + 1).trim();
        if (k === 'OPENAI_API_KEY') {
          apiKey = v;
          break;
        }
      }
    }

    if (!apiKey) {
      throw new Error('OPENAI_API_KEY not found — set it in your environment or in ~/.gpt-context-mem/.env');
    }

    this.client = new OpenAI({ apiKey });
  }

  async generateObservation(prompt: string): Promise<string> {
    try {
      const response = await this.client.chat.completions.create({
        model: this.config.model,
        max_tokens: this.config.max_tokens,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
      });
      const content = response.choices[0]?.message?.content;
      if (!content) throw new Error('OpenAI returned empty response for observation generation');
      return content;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('OpenAI returned')) throw err;
      throw new Error(`OpenAI API error in generateObservation: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async generateSummary(prompt: string): Promise<string> {
    try {
      const response = await this.client.chat.completions.create({
        model: this.config.model,
        max_tokens: this.config.max_tokens,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.1,
      });
      const content = response.choices[0]?.message?.content;
      if (!content) throw new Error('OpenAI returned empty response for summary generation');
      return content;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('OpenAI returned')) throw err;
      throw new Error(`OpenAI API error in generateSummary: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
