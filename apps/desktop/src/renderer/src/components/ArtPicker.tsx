/** Gera até 3 opções de arte de fundo e deixa o usuário escolher qual prevalece. */
import { useCallback, useEffect, useState } from 'react';
import type { ArtOptionDTO, EstimateDTO, ProjectVM } from '@ycs/services';
import { api } from '../api';
import { Icon } from './Icon';
import { useAction, useToast } from './ui';
import { EstimateBox, JobBar, useAiJob } from './ai';
import { tx } from '../i18n';

export interface ArtPromptInput {
  label: string;
  prompt: string;
}

export function ArtPicker(props: { projectId: string; currentBackground: string | null; prompts: ArtPromptInput[]; imageReady: boolean; onChanged: (vm: ProjectVM) => void }) {
  const run = useAction();
  const toast = useToast();
  const [prompts, setPrompts] = useState<ArtPromptInput[]>(() => padPrompts(props.prompts));
  const [includeTitle, setIncludeTitle] = useState(false);
  // Conceitos de capa calculados pelo app completam propostas vazias (ex.: a IA não escreveu as 3).
  useEffect(() => {
    if (props.prompts.filter((p) => p.prompt.trim()).length >= 3) return;
    let alive = true;
    void api.ai.artConcepts(props.projectId).then(
      (concepts) => alive && setPrompts((cur) => cur.map((p, i) => (p.prompt.trim() || !concepts[i] ? p : { ...concepts[i]! }))),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [props.projectId, props.prompts]);
  const [options, setOptions] = useState<ArtOptionDTO[]>([]);
  const [est, setEst] = useState<EstimateDTO | null>(null);
  const [confirmOver, setConfirmOver] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const { job, start, cancel, busy } = useAiJob();
  const active = prompts.filter((p) => p.prompt.trim());

  const reload = useCallback(async () => setOptions(await api.ai.listArt(props.projectId)), [props.projectId]);
  useEffect(() => {
    void run(reload);
  }, [run, reload]);
  useEffect(() => {
    if (!props.imageReady || active.length === 0) return setEst(null);
    void api.ai.estimateArt(active.length).then(setEst, () => setEst(null));
  }, [active.length, props.imageReady]);

  const generate = async () => {
    const out = await start(tx('Gerando artes…', 'Generating art…'), (jobId) =>
      api.ai.generateArt(
        jobId,
        props.projectId,
        active.map((p) => p.prompt),
        confirmOver,
        includeTitle,
      ),
    );
    if (out) await reload();
  };

  const choose = async (o: ArtOptionDTO) => {
    const vm = await run(() => api.ai.chooseArt(props.projectId, o.name), tx('Arte definida como fundo da campanha.', 'Art set as the campaign background.'));
    if (vm) {
      setChosen(o.name);
      props.onChanged(vm);
    }
  };

  /** Sem provedor de imagem: copia o prompt final (com as restrições fixas) para gerar num chatbot. */
  const copyPrompt = async (p: ArtPromptInput) => {
    const ok = await run(async () => {
      await api.shell.copyText(await api.ai.finalArtPrompt(props.projectId, p.prompt, includeTitle));
      return true;
    });
    if (ok) toast('ok', tx(`Prompt "${p.label}" copiado. Gere a imagem no chatbot, salve e use "Usar imagem própria".`, `Prompt "${p.label}" copied. Generate the image in the chatbot, save it and use "Use my own image".`));
  };

  const importOwn = async () => {
    const vm = await run(() => api.projects.backgroundDialog(props.projectId));
    if (vm) {
      setChosen(null);
      props.onChanged(vm);
    }
  };

  return (
    <div className="art-picker">
      <div className="art-prompts">
        {prompts.map((p, i) => (
          <div key={i} className="art-prompt">
            <input
              className="input"
              value={p.label}
              placeholder={tx(`Proposta ${i + 1}`, `Proposal ${i + 1}`)}
              onChange={(e) => setPrompts(prompts.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))}
            />
            <textarea
              className="textarea"
              rows={4}
              value={p.prompt}
              placeholder={tx('Descreva a arte (deixe vazio para gerar menos opções)', 'Describe the art (leave empty to generate fewer options)')}
              onChange={(e) => setPrompts(prompts.map((x, k) => (k === i ? { ...x, prompt: e.target.value } : x)))}
            />
            {!props.imageReady && (
              <button className="btn sm" disabled={!p.prompt.trim()} onClick={() => void copyPrompt(p)}>
                <Icon name="copy" size={13} /> {tx('Copiar para gerar no chatbot', 'Copy to generate in the chatbot')}
              </button>
            )}
          </div>
        ))}
      </div>
      <label className="checkbox" style={{ marginTop: 10 }}>
        <input type="checkbox" checked={includeTitle} onChange={(e) => setIncludeTitle(e.target.checked)} /> {tx('Incluir o título na arte (visual de capa)', 'Include the title in the art (cover look)')}
      </label>
      <div className="small muted" style={{ margin: '4px 0 10px' }}>
        {includeTitle
          ? tx('O título vai como logo no terço inferior. O YARG já escreve o título por cima da arte, então pode duplicar, e geradores às vezes erram letras.', 'The title goes in as a logo in the lower third. YARG already writes the title over the art, so it may show twice, and generators sometimes get letters wrong.')
          : tx('Sem texto na imagem: o YARG já escreve o título e a descrição por cima da arte.', 'No text in the image: YARG already writes the title and description over the art.')}{' '}
        {tx(
          'Todo prompt recebe automaticamente o estilo de capa de jogo de ritmo (edição de banda de Rock Band/Guitar Hero), o título e o tema da campanha, formato 16:9 com o topo escuro, integrantes ilustrados sem rosto fiel, sem logos oficiais e sem copiar capas.',
          "Every prompt automatically gets the rhythm game cover style (a Rock Band/Guitar Hero band edition), the campaign's title and theme, 16:9 format with a dark top, illustrated members without a faithful likeness, no official logos and no copied covers.",
        )}
      </div>
      {props.imageReady ? (
        <>
          <EstimateBox est={est} loading={active.length > 0 && !est} confirmOver={confirmOver} setConfirmOver={setConfirmOver} />
          <JobBar job={job} onCancel={cancel} />
          <div className="row" style={{ marginTop: 12, gap: 8 }}>
            <button className="btn primary" disabled={busy || active.length === 0 || !est || (est.overBudget && !confirmOver)} onClick={() => void generate()}>
              <Icon name="image" size={15} /> {tx(`Gerar ${active.length} opç${active.length === 1 ? 'ão' : 'ões'}`, `Generate ${active.length} option${active.length === 1 ? '' : 's'}`)}
            </button>
            <button className="btn" disabled={busy} onClick={() => void importOwn()}>
              <Icon name="upload" size={15} /> {tx('Usar imagem própria', 'Use my own image')}
            </button>
          </div>
        </>
      ) : (
        <div className="callout info">
          <Icon name="info" />
          <div style={{ flex: 1 }}>
            {tx(
              'Sem API de imagem: copie uma proposta, gere a imagem no chatbot (ChatGPT, Gemini…), salve o arquivo PNG ou JPEG e escolha-o aqui. Para gerar direto no app, configure OpenAI ou Gemini em',
              'No image API: copy a proposal, generate the image in the chatbot (ChatGPT, Gemini…), save the PNG or JPEG file and choose it here. To generate directly in the app, set up OpenAI or Gemini in',
            )}{' '}
            <a href="#/settings">{tx('Configurações', 'Settings')}</a>.
          </div>
          <button className="btn primary sm" onClick={() => void importOwn()}>
            <Icon name="upload" size={14} /> {tx('Usar imagem própria', 'Use my own image')}
          </button>
        </div>
      )}

      {options.length > 0 && (
        <>
          <div className="section-title">{tx('Opções geradas — clique para escolher', 'Generated options — click to choose')}</div>
          <div className="art-grid">
            {options.map((o) => (
              <div key={o.name} className={`art-option ${chosen === o.name ? 'chosen' : ''}`}>
                <button className="art-thumb" style={{ backgroundImage: `url("${o.url}")` }} onClick={() => void choose(o)} title={tx('Usar como fundo da campanha', 'Use as the campaign background')}>
                  {chosen === o.name && (
                    <span className="pill ok">
                      <Icon name="check" size={12} /> {tx('escolhida', 'chosen')}
                    </span>
                  )}
                </button>
                <div className="row small" style={{ justifyContent: 'space-between' }}>
                  <span className="muted mono">{o.label}</span>
                  <button
                    className="btn ghost icon-btn"
                    title={tx('Apagar esta opção', 'Delete this option')}
                    onClick={async () => {
                      await run(() => api.ai.deleteArt(props.projectId, o.name));
                      await reload();
                    }}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="small muted">{tx('Só a arte escolhida entra no .preset exportado. As outras ficam guardadas no projeto até você apagar.', 'Only the chosen art goes into the exported .preset. The others stay saved in the project until you delete them.')}</div>
        </>
      )}
      {props.currentBackground && (
        <div className="small muted" style={{ marginTop: 8 }}>
          <Icon name="check" size={12} /> {tx('A campanha já tem um fundo definido.', 'The campaign already has a background.')}
        </div>
      )}
    </div>
  );
}

function padPrompts(p: ArtPromptInput[]): ArtPromptInput[] {
  const out = p.slice(0, 3).map((x) => ({ ...x }));
  while (out.length < 3) out.push({ label: tx(`Proposta ${out.length + 1}`, `Proposal ${out.length + 1}`), prompt: '' });
  return out;
}
