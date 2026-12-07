import type { Metadata } from 'next';
import { NEXO_CONTACT_EMAIL, NEXO_RESPONSIBLE_LINE } from '@/core/constants/contact';
import { LegalPage, MailLink } from '@/presentation/view/legal/legal-page';

export const metadata: Metadata = {
  title: 'Política de Privacidade',
  description: 'Como o Nexo Finance trata seus dados pessoais, conforme a LGPD.',
};

export default function PrivacidadePage() {
  return (
    <LegalPage
      badge="Privacidade e LGPD"
      title="Política de Privacidade"
      updatedAt="7 de dezembro de 2026"
      intro={
        <>
          O Nexo Finance é um software de gestão financeira da marca Exímia Tech. O controlador dos dados tratados no
          Nexo é {NEXO_RESPONSIBLE_LINE}, que também responde como encarregado (contato abaixo). Os dados da conta de pagamento e das operações PIX também são tratados pelo{' '}
          <strong className="text-foreground">Asaas</strong>, instituição de pagamento parceira que executa e liquida as
          operações, conforme a política de privacidade dele.
        </>
      }
      sections={[
        {
          title: 'Dados que tratamos e para quê',
          body: (
            <ul className="space-y-2 list-disc list-inside">
              <li>
                <strong className="text-foreground">Conta:</strong> nome, e-mail e identificador de login, para autenticar
                você e enviar comprovantes e alertas.
              </li>
              <li>
                <strong className="text-foreground">Dados financeiros:</strong> contas, extratos, cartões, assinaturas e
                centros de custo que você cadastra ou conecta, para exibir seus relatórios.
              </li>
              <li>
                <strong className="text-foreground">Operações:</strong> valor, data e situação de PIX e pagamentos, para
                aplicar limites, evitar duplicidade e manter o histórico.
              </li>
              <li>
                <strong className="text-foreground">Registros de segurança:</strong> ação, horário, endereço IP e
                identificador da requisição. Esses registros não guardam chave PIX, CPF, senha nem token.
              </li>
              <li>
                <strong className="text-foreground">Biometria:</strong> usada só no seu aparelho (Face ID, Touch ID ou
                leitor do Android). O Nexo não recebe nem armazena sua biometria.
              </li>
            </ul>
          ),
        },
        {
          title: 'Com quem os dados são compartilhados',
          body: (
            <ul className="space-y-2 list-disc list-inside">
              <li><strong className="text-foreground">Asaas:</strong> execução da conta de pagamento, PIX e boletos.</li>
              <li><strong className="text-foreground">Pluggy:</strong> Open Finance, só com o seu consentimento.</li>
              <li><strong className="text-foreground">Google Firebase:</strong> login e banco de dados (região São Paulo).</li>
              <li>
                <strong className="text-foreground">Google Gemini:</strong> quando você usa o assistente, a pergunta e os
                dados necessários para responder são enviados ao modelo.
              </li>
              <li><strong className="text-foreground">Resend:</strong> envio de comprovantes e alertas por e-mail.</li>
              <li><strong className="text-foreground">Vercel:</strong> hospedagem do portal e do servidor.</li>
            </ul>
          ),
        },
        {
          title: 'O que não fazemos',
          body: <p>Não vendemos dados e não os usamos para publicidade. Chaves de serviço ficam só no servidor, nunca no aplicativo ou no navegador.</p>,
        },
        {
          title: 'Segurança',
          body: (
            <p>
              Toda comunicação usa HTTPS. O servidor confere a identidade de cada pedido, aplica limites e registra as
              operações. O acesso ao banco de dados é restrito ao próprio usuário ou ao servidor.
            </p>
          ),
        },
        {
          title: 'Por quanto tempo guardamos',
          body: (
            <p>
              Enquanto a conta estiver ativa. Após o encerramento, apagamos os dados do Nexo, exceto o que a lei obrigar a
              manter (por exemplo, registros de operações financeiras, mantidos também pelo parceiro de pagamento).
            </p>
          ),
        },
        {
          title: 'Seus direitos (art. 18 da LGPD)',
          body: (
            <p>
              Você pode confirmar o tratamento, acessar, corrigir, exportar seus dados (Configurações, Portabilidade LGPD),
              revogar consentimentos de Open Finance e pedir a exclusão. Contato do encarregado:{' '}
              <MailLink to={NEXO_CONTACT_EMAIL} />.
            </p>
          ),
        },
      ]}
    />
  );
}
