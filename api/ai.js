// ESTOQUE-ME — Vercel Serverless Function para I.A. (/api/ai)
// Permite que qualquer usuário use o assistente sem expor a chave de API no frontend.

export default async function handler(req, res) {
  // Configuração de CORS
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: { message: 'Método não permitido (use POST)' } });
  }

  try {
    const { messages, model, temperature, max_tokens } = req.body || {};

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: { message: 'Formato inválido: "messages" é obrigatório.' } });
    }

    // 1. Chave enviada pelo cliente (se o usuário informou uma personalizada na UI)
    const authHeader = req.headers.authorization || '';
    const clientKey = authHeader.startsWith('Bearer ')
      ? authHeader.substring(7).trim()
      : authHeader.trim();

    // 2. Chave padrão do servidor (configurada nas Variáveis de Ambiente da Vercel)
    const serverKey = (process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || process.env.AI_API_KEY || '').trim();

    const apiKey = clientKey || serverKey;

    if (!apiKey) {
      return res.status(500).json({
        error: {
          message: 'Chave de I.A. não configurada no servidor. Configure a variável GROQ_API_KEY no painel da Vercel (Settings > Environment Variables) ou insira uma chave na interface.'
        }
      });
    }

    const isOpenAi = apiKey.startsWith('sk-');
    const endpoint = isOpenAi
      ? 'https://api.openai.com/v1/chat/completions'
      : 'https://api.groq.com/openai/v1/chat/completions';

    let chosenModel = isOpenAi
      ? (model && model.startsWith('gpt-') ? model : 'gpt-4o-mini')
      : (model || 'openai/gpt-oss-120b');

    let response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: chosenModel,
        messages,
        temperature: typeof temperature === 'number' ? temperature : 0.7,
        max_tokens: typeof max_tokens === 'number' ? max_tokens : 1000
      })
    });

    // Fallback automático para outros modelos da Groq caso o selecionado esteja instável
    if (!response.ok && !isOpenAi) {
      const fallbacks = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'groq/compound', 'qwen/qwen3.6-27b']
        .filter(m => m !== chosenModel);

      for (const fbModel of fallbacks) {
        try {
          const fbRes = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${apiKey}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              model: fbModel,
              messages,
              temperature: typeof temperature === 'number' ? temperature : 0.7,
              max_tokens: typeof max_tokens === 'number' ? max_tokens : 1000
            })
          });

          if (fbRes.ok) {
            response = fbRes;
            break;
          }
        } catch (fbErr) {
          console.warn('[estoque-me-api] erro no fallback:', fbErr);
        }
      }
    }

    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (err) {
    console.error('[estoque-me-api] erro interno:', err);
    return res.status(500).json({ error: { message: err.message || 'Erro interno ao consultar I.A.' } });
  }
}
