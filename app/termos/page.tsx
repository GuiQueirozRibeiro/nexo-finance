import type { Metadata } from 'next';
import { NEXO_CONTACT_EMAIL, NEXO_RESPONSIBLE_LINE } from '@/core/constants/contact';
import { LegalPage, MailLink } from '@/presentation/view/legal/legal-page';

export const metadata: Metadata = {
  title: 'Termos de Uso',
  description: 'Termos de uso do Nexo Finance, software de gestão financeira da Exímia Tech.',
};

export default function TermosPage() {
  return (
    <LegalPage
      badge="Termos de Uso"
      title="Termos de Uso do Nexo Finance"
      updatedAt="7 de dezembro de 2026"
      intro={
        <>
          <strong className="text-foreground">O Nexo não é banco nem instituição de pagamento.</strong> O Nexo Finance é um
          software de gestão financeira desenvolvido sob a marca Exímia Tech por {NEXO_RESPONSIBLE_LINE}. A conta de
          pagamento, a guarda do saldo e a liquidação de PIX e boletos são feitas pelo{' '}
          <strong className="text-foreground">Asaas</strong>, instituição de pagamento autorizada pelo Banco Central
          (código bancário 461). O Nexo não está autorizado pelo Banco Central a funcionar como instituição de
          pagamento e não guarda dinheiro de clientes.
        </>
      }
      sections={[
        {
          title: 'O que é o Nexo e quem é o responsável',
          body: (
            <p>
              Responsável pelo Nexo: {NEXO_RESPONSIBLE_LINE}, que atua com a marca Exímia Tech.{' '}
              O Nexo reúne em um só lugar suas contas, extratos, cartões, assinaturas e centros de custo, e dá acesso às
              operações da conta mantida no parceiro de pagamento. O portal web, o aplicativo e o console corporativo
              usam o mesmo servidor e as mesmas regras de segurança.
            </p>
          ),
        },
        {
          title: 'Parceiros que executam as operações',
          body: (
            <ul className="space-y-2 list-disc list-inside">
              <li>
                <strong className="text-foreground">Asaas</strong> (instituição de pagamento autorizada pelo Banco Central,
                código bancário 461): abertura e manutenção da conta de pagamento, saldo, envio e recebimento de PIX,
                cobranças e pagamento de boletos. O comprovante oficial de cada operação é emitido pelo Asaas. A situação
                de qualquer instituição pode ser consultada no site do Banco Central (bcb.gov.br).
              </li>
              <li>
                <strong className="text-foreground">Pluggy:</strong> conexão Open Finance com outros bancos, somente com o
                seu consentimento, que pode ser revogado a qualquer momento.
              </li>
            </ul>
          ),
        },
        {
          title: 'Cadastro e acesso',
          body: (
            <p>
              O acesso é pessoal. Você é responsável por manter a senha e o aparelho protegidos. Somente contas
              habilitadas pela equipe do Nexo podem movimentar dinheiro; as demais usam o Nexo apenas para organização
              financeira. O parceiro de pagamento pode pedir dados e documentos de identificação exigidos pelas regras
              de prevenção à lavagem de dinheiro.
            </p>
          ),
        },
        {
          title: 'Limites e segurança das operações',
          body: (
            <ul className="space-y-2 list-disc list-inside">
              <li>
                Toda saída de dinheiro passa por limites por operação e diários, com limites menores no período noturno,
                verificados no servidor a cada pedido.
              </li>
              <li>
                Você pode reduzir seus limites em Configurações. A redução vale na hora; aumentos passam a valer 24 horas
                depois.
              </li>
              <li>
                Cada pedido tem identificador único para evitar envio em duplicidade. Operações recusadas por limite geram
                alerta de segurança por e-mail, que não pode ser desligado.
              </li>
              <li>No aplicativo, operações exigem confirmação com a biometria do aparelho.</li>
            </ul>
          ),
        },
        {
          title: 'Assistente com inteligência artificial',
          body: (
            <p>
              O assistente responde com base nos seus dados, usando o modelo Gemini, do Google. As respostas são
              informativas, podem conter erros e não são recomendação de investimento. O assistente pode sugerir um PIX,
              mas nenhum envio acontece sem a sua confirmação e sem passar pelos limites do servidor.
            </p>
          ),
        },
        {
          title: 'Responsabilidades e limitações',
          body: (
            <p>
              Saldos e extratos de outros bancos são exibidos como recebidos via Open Finance e podem ter atraso. Lançamentos
              manuais (cartões externos, assinaturas, centros de custo) são de responsabilidade de quem os cadastra. Em caso
              de divergência sobre uma operação, vale o registro do parceiro de pagamento.
            </p>
          ),
        },
        {
          title: 'Encerramento',
          body: (
            <p>
              Você pode pedir o encerramento a qualquer momento em Configurações. O saldo precisa ser transferido antes. O
              tratamento dos dados após o encerramento segue a Política de Privacidade.
            </p>
          ),
        },
        {
          title: 'Atendimento',
          body: (
            <p>
              Dúvidas, contestação de operações e pedidos: <MailLink to={NEXO_CONTACT_EMAIL} />. Os e-mails
              automáticos do Nexo saem de um endereço que não recebe mensagens; para responder, use este contato ou
              responda o próprio e-mail, que chega aqui.
            </p>
          ),
        },
      ]}
    />
  );
}
