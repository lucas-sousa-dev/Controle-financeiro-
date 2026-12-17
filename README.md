# Gestão Financeira

Aplicativo web responsivo de organização de dívidas, contas e compromissos financeiros, com controle complementar de receitas e despesas. Desenvolvido por Lucas Sousa como projeto de aprendizado e portfólio.

**Versão funcional publicada:** [2.2 — 17/12/2026](CHANGELOG.md)  
**Acesso:** [Abrir Gestão Financeira](https://lucas-sousa-dev.github.io/Controle-financeiro-/)

## Como utilizar

| Área | Funcionalidades |
| --- | --- |
| Início | Saldo de dívidas em aberto, pendências do mês, pagos, vencidos, previsão do mês seguinte e progresso. Não depende de receitas cadastradas. |
| Dívidas | Contas únicas, parceladas e recorrentes; pagamentos, estornos, filtros, cadastro e gerenciamento por conta. |
| Extrato | Receitas e despesas realizadas, movimentações vinculadas aos pagamentos e saldo acumulado. |
| Relatórios | Calendário de pagamentos futuros, histórico, categorias, exportação CSV e impressão/PDF pelo navegador. |
| Ajustes | Backup e restauração completos em JSON, opções antigas de backup e limpeza de dados. |

### Cadastro de dívida existente

1. Toque em **Nova conta** ou abra o cadastro em Dívidas.
2. Informe a descrição, o valor por parcela (ou valor total), a quantidade total e as parcelas já pagas.
3. Informe a data do **próximo vencimento a pagar**, e não do início do contrato.
4. Confira a prévia da próxima parcela e salve.

Exemplo: 48 parcelas, nove pagas, próximo vencimento em 10/01/2027. Janeiro corresponde a 10/48, fevereiro a 11/48. Os pagamentos anteriores são marcados nos meses anteriores, com datas estimadas e sem gerar novas despesas no extrato.

### Corrigir ou excluir um cadastro

- **Ajustar sequência de parcelas:** reorganiza vencimentos e número de parcelas já pagas de séries antigas completas, sem pagamentos vinculados ao extrato. Se houver pagamentos vinculados ou parcelas já excluídas, o ajuste automático é bloqueado por segurança.
- **Gerenciar contas cadastradas:** lista todos os compromissos independentemente do mês, incluindo quitados.
- **Excluir conta completa:** exclui todas as parcelas, pagas e pendentes, e os lançamentos de pagamento vinculados àquela conta, após confirmação. Isso pode alterar os saldos do extrato; faça backup antes. Outras movimentações e contas não são excluídas.
- Dívidas quitadas não aparecem no painel de dívidas em aberto; continuam disponíveis na área de gerenciamento.

## Particularidades e limites

- Mês e aba selecionados são preservados após atualizar a página.
- Contas recorrentes abrangem apenas os meses cadastrados; não são geradas indefinidamente.
- O saldo devedor soma parcelas abertas; não calcula juros, descontos de antecipação ou amortizações parciais.
- A aplicação **não se conecta ao banco**, não efetua pagamentos e não oferece sincronização entre dispositivos ou autenticação.
- O armazenamento é local no navegador. GitHub Pages hospeda o código, não os registros financeiros de cada usuário. Limpar dados do navegador pode apagar o histórico: mantenha backups em local seguro.
- Ferramenta de organização pessoal, não substitui serviços profissionais contábeis ou fiscais.

## Tecnologias e arquitetura

HTML5, CSS3, JavaScript sem framework, localStorage, JSON, CSV, PWA (manifesto e Service Worker) e GitHub Pages.

| Arquivo | Responsabilidade |
| --- | --- |
| `index.html` | Interface principal |
| `style.css`, `agenda.css`, `dashboard.css` | Estilos responsivos |
| `script.js` | Movimentações, saldos, histórico e exportação |
| `agenda.js` | Dívidas, parcelas, pagamentos e gerenciamento |
| `dashboard.js` | Navegação e indicadores do painel |
| `manifest.webmanifest`, `service-worker.js` | Instalação e cache PWA |
| `tests/` | Testes automatizados de lógica |
| [CHANGELOG.md](CHANGELOG.md) | Histórico de alterações |

## Desenvolvimento e testes

Clone o repositório e sirva o conteúdo da pasta raiz em um servidor HTTP local. O caminho de publicação do PWA está configurado para `/Controle-financeiro-/` no GitHub Pages.

```bash
node --test tests/*.test.cjs
```

Na versão 2.2, 19 testes automatizados de lógica passaram, contemplando parcelas, pagamentos, exclusão integral, preservação de outras contas, falha de gravação e preferências de navegação. A instalação no Android foi testada em versão anterior; o teste manual completo da versão atual, incluindo funcionamento offline, continua pendente.

## Próximos passos

Validar a experiência em dispositivos móveis, melhorar a clareza de cadastro e relatórios e avaliar futuras funcionalidades de sincronização e avisos. Alterações funcionais serão acumuladas em uma versão de desenvolvimento antes da publicação aprovada.

## Manutenção da documentação

Atualize o `README.md` e o [CHANGELOG.md](CHANGELOG.md) no mesmo commit ou pull request de cada mudança relevante. Diferencie o que está implementado, o que foi testado e o que permanece planejado. Não anuncie funcionalidades pendentes, não exponha credenciais e não crie uma versão de aplicativo apenas por revisar documentação.
