import 'dotenv/config';
import { SarvamAIClient } from 'sarvamai';

const apiKey = process.env.SARVAM_API_KEY;
if (!apiKey) {
  console.error('SARVAM_API_KEY is missing from environment variables.');
  process.exit(1);
}

const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });

const response = await client.chat.completions({
  model: 'sarvam-105b-conversations',
  messages: [
    {
      role: 'user',
      content: 'ನಮಸ್ಕಾರ! ಕನ್ನಡದಲ್ಲಿ ಒಂದು ಸಾಲಿನಲ್ಲಿ ಆರೋಗ್ಯ ಸಹಾಯಕ ಆಸ್ಪತ್ರೆ ಸ್ವಾಗತ ಸಂದೇಶ ನೀಡಿ.',
    },
  ],
  max_tokens: 100,
});

console.log(response.choices?.[0]?.message?.content ?? response);
