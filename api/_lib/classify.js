// Reserv när ordlistan inte känner igen en vara: ett litet anrop till Claude Haiku.
// Körs bara om ANTHROPIC_API_KEY finns i Vercel; annars hamnar varan i "Övrigt" som förut.
import Anthropic from '@anthropic-ai/sdk';
import { CATEGORIES } from '../../shared/parse.js';

const IDS = CATEGORIES.map(c => c.id);
let client = null;

export function llmEnabled() { return Boolean(process.env.ANTHROPIC_API_KEY); }

// names: string[] -> { [name]: catId } (bara de som fick en säker kategori)
export async function classifyWithLLM(names) {
  if (!llmEnabled() || !names.length) return {};
  client = client || new Anthropic({ timeout: 6000, maxRetries: 1 });
  const list = names.slice(0, 20);
  try {
    const response = await client.messages.create({
      model: 'claude-haiku-5-5',
      max_tokens: 1024,
      output_config: {
        effort: 'low',
        format: {
          type: 'json_schema',
          schema: {
            type: 'object',
            properties: {
              varor: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { namn: { type: 'string' }, kategori: { type: 'string', enum: IDS } },
                  required: ['namn', 'kategori'],
                  additionalProperties: false,
                },
              },
            },
            required: ['varor'],
            additionalProperties: false,
          },
        },
      },
      system: 'Du sorterar varor på en svensk inköpslista i butikens avdelningar. Kategorier: '
        + CATEGORIES.map(c => `${c.id} = ${c.name}`).join('; ')
        + '. Välj avdelningen där varan normalt står i en svensk mataffär. Använd "ovrigt" bara om inget passar.',
      messages: [{ role: 'user', content: 'Varor:\n' + list.map(n => '- ' + n).join('\n') }],
    });
    if (response.stop_reason === 'refusal') return {};
    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
    let data;
    try { data = JSON.parse(text); } catch { return {}; }
    const out = {};
    for (const r of data.varor || []) {
      if (!r || !IDS.includes(r.kategori) || r.kategori === 'ovrigt') continue;
      const hit = list.find(n => n.toLowerCase() === String(r.namn).toLowerCase());
      if (hit) out[hit] = r.kategori;
    }
    return out;
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) console.warn('Klassificering: för många anrop just nu');
    else if (error instanceof Anthropic.APIError) console.warn(`Klassificering: API-fel ${error.status}`);
    else console.warn('Klassificering misslyckades:', error.message);
    return {};
  }
}
