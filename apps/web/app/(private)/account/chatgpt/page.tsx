import { Suspense } from 'react';
import { ChatGptConsent } from '@/components/auth/chatgpt-consent';

export const metadata = {
  title: 'Conectar ChatGPT',
  referrer: 'no-referrer' as const,
};

export default function ChatGptPage() {
  return (
    <main className="content-page" id="main-content">
      <header className="page-heading">
        <h1>Conectar ChatGPT</h1>
      </header>
      <section className="detail-section">
        <Suspense fallback={<p role="status">Verificando la solicitud…</p>}>
          <ChatGptConsent />
        </Suspense>
      </section>
    </main>
  );
}
