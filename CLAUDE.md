# Instruções para o agente de desenvolvimento

Você está iniciando o YARG Career Studio, um aplicativo desktop local-first para criar campanhas e atuar como launcher de jogos personalizados do YARG. Leia `README.pt-BR.md`, `docs/ESPECIFICACAO.md` e os exemplos em `fixtures/`.

## Regras fundamentais
- Não reimplemente a engine musical do YARG. Use a instalação existente do usuário.
- Não invente parâmetros CLI, formatos, enums, IDs, APIs ou paths. Consulte o código da versão instalada e use exportações reais como contrato. Trate `Unknown`, ausência de dados e incompatibilidades explicitamente.
- Não escreva em arquivos reais de perfis, presets, bindings, scores ou Steam sem preview, consentimento, backup e rollback. Não altere a Stable para testar a Nightly. Não resete progresso.
- Separe identificação determinística de charts de sugestões criativas da IA. A IA nunca deve fabricar referências, inventar músicas disponíveis ou fornecer código executável a ser rodado automaticamente.
- Preservar IDs existentes em edições e permitir criar uma cópia com IDs novos intencionalmente. A mesma composição de perfis ativos importa para recuperar o save.
- Modo manual deve funcionar offline e sem API. IA é opcional, com chave do próprio usuário, limites de custo, armazenamento seguro e revisão antes de aplicar. Não exportar segredos.
- Não incluir músicas, charts ou artes sem direitos no pacote público; distribuir manifestos e referências autorizadas.
- Windows primeiro; não introduzir dependências e serviços desnecessários. TypeScript/React e Tauri 2 são proposta, não obrigação: avalie e justifique mudanças. A escolha final deve facilitar acesso local seguro, testes e empacotamento.

## Primeiro trabalho solicitado
1. Analise os arquivos reais e a especificação; faça um plano curto com os módulos, decisões, riscos e hipóteses que exigem verificação.
2. Implemente primeiro o núcleo sem UI: importação da biblioteca, leitura e escrita segura do ZIP `.preset`, preservação de campos desconhecidos, validação da estrutura e testes de round-trip. Use a fixture final e as regressões de Source. Não declare compatibilidade in-game sem teste humano no YARG.
3. Depois implemente uma UI manual mínima: biblioteca, seleção de músicas, capítulos, progressão, revisão/validação e exportação. Exiba claramente itens ambíguos/não resolvidos.
4. Em etapa independente, implemente a estante de campanhas com capas, gerenciamento de projetos e botão Jogar. Faça primeiro o lançamento normal do YARG com instruções manuais de navegação, então investigue abertura direta por meios suportados.
5. Só depois implemente aplicação transacional de presets visuais, Steam, IA opcional, compartilhamento e recursos extras.

Ao concluir cada etapa, registre testes, limitações reais, arquivos modificados e como reproduzir. Comece por um projeto mínimo que compila e passa os testes, não por uma maquete visual que não funciona.
