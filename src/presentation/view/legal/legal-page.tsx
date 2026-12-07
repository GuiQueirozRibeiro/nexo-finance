import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { NexoNavbar } from '@/presentation/view/components/nexo-navbar';

export interface LegalSection {
  readonly title: string;
  readonly body: ReactNode;
}

/** Layout comum de Termos e Privacidade. */
export function LegalPage({
  badge,
  title,
  updatedAt,
  intro,
  sections,
}: {
  readonly badge: string;
  readonly title: string;
  readonly updatedAt: string;
  readonly intro: ReactNode;
  readonly sections: readonly LegalSection[];
}) {
  return (
    <div className="min-h-screen nexo-page flex flex-col">
      <NexoNavbar />
      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-8 py-10 sm:py-16">
        <Link href="/" className="inline-flex items-center gap-2 text-xs nexo-text-secondary hover:text-[#ff5500] mb-8 transition-colors">
          <ArrowLeft className="h-4 w-4" />
          <span>Voltar para a página inicial</span>
        </Link>
        <div className="space-y-4 mb-10">
          <span className="inline-flex items-center rounded-full nexo-elevated px-3 py-1 text-xs text-[#ff5500] font-medium">{badge}</span>
          <h1 className="font-heading text-3xl sm:text-4xl tracking-tight">{title}</h1>
          <p className="text-sm nexo-text-secondary">Última atualização: {updatedAt}</p>
          <div className="rounded-2xl border border-[#ff5500]/40 bg-[#ff5500]/10 p-4 text-sm leading-relaxed">{intro}</div>
        </div>
        <div className="nexo-card rounded-3xl p-6 sm:p-10 space-y-8 text-sm leading-relaxed nexo-text-secondary">
          {sections.map((section, index) => (
            <section key={section.title} className="space-y-3">
              <h2 className="text-lg font-heading text-foreground">
                {index + 1}. {section.title}
              </h2>
              {section.body}
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}

export function MailLink({ to }: { readonly to: string }) {
  return (
    <a href={`mailto:${to}`} className="text-[#ff5500] hover:underline font-medium">
      {to}
    </a>
  );
}
