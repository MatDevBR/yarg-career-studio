import { useState } from 'react';
import { api } from '../../api';
import { Icon } from '../../components/Icon';
import { ArtPicker, type ArtPromptInput } from '../../components/ArtPicker';
import { CommitInput, Field, useAction } from '../../components/ui';
import type { EditorCtx } from '../Editor';
import { tx } from '../../i18n';

export function Overview({ ctx }: { ctx: EditorCtx }) {
  const run = useAction();
  const { vm, exec } = ctx;
  const c = vm.campaign;
  const s = vm.summary;
  const [aiArt, setAiArt] = useState<{ imageReady: boolean; concepts: ArtPromptInput[] } | null>(null);

  const openAiArt = async () => {
    const st = await run(() => Promise.all([api.ai.status(), api.ai.artConcepts(s.id)]));
    if (st) setAiArt({ imageReady: st[0].ready.image, concepts: st[1] });
  };

  const pickBg = async () => {
    const next = await run(() => api.projects.backgroundDialog(s.id));
    if (next) ctx.setVm(next);
  };
  const removeBg = async () => {
    const next = await run(() => api.projects.removeBackground(s.id));
    if (next) ctx.setVm(next);
  };

  return (
    <div className="overview">
      <div>
        <div className="panel panel-pad">
          <Field label={tx('Nome', 'Name')} hint={tx('Name — exibido no menu de carreira; o YARG também usa no nome do arquivo instalado.', 'Name — shown in the career menu; YARG also uses it in the installed file name.')}>
            <CommitInput value={c.name} onCommit={(v) => void exec({ type: 'setCampaign', fields: { Name: v } })} />
          </Field>
          <Field label={tx('Título', 'Title')} hint={tx('Title — o editor do YARG às vezes grava vazio; o Career Studio preserva o que existir.', 'Title — the YARG editor sometimes saves it empty; Career Studio keeps whatever is there.')}>
            <CommitInput value={c.title} onCommit={(v) => void exec({ type: 'setCampaign', fields: { Title: v || null } })} />
          </Field>
          <Field label={tx('Descrição', 'Description')} hint={tx('Aparece sobre a arte, no painel esquerdo do menu de carreira.', 'Shown over the art, in the left panel of the career menu.')}>
            <CommitInput multiline value={c.description} onCommit={(v) => void exec({ type: 'setCampaign', fields: { Description: v } })} />
          </Field>
          <Field label={tx('Source do preset', 'Preset Source')} hint={tx('Identificador do autor do preset. NÃO é a Source das músicas (SongTuple).', "Identifier of the preset author. NOT the songs' Source (SongTuple).")}>
            <CommitInput value={c.source} onCommit={(v) => void exec({ type: 'setCampaign', fields: { Source: v || null } })} />
          </Field>
        </div>

        <div className="section-title">{tx('Identidade técnica', 'Technical identity')}</div>
        <div className="panel panel-pad">
          <dl className="kv">
            <dt>{tx('Id da campanha', 'Campaign Id')}</dt>
            <dd className="mono">{s.presetId}</dd>
            <dt>{tx('Arquivo ao instalar', 'File when installed')}</dt>
            <dd className="mono">custom/careers/{s.installFileName}</dd>
            <dt>{tx('Formato alvo', 'Target format')}</dt>
            <dd>{vm.profileLabel}</dd>
            <dt>{tx('Origem', 'Origin')}</dt>
            <dd>{s.origin.kind === 'imported' ? tx(`Importada de ${s.origin.fileName}`, `Imported from ${s.origin.fileName}`) : s.origin.kind === 'duplicated' ? tx('Cópia com IDs novos', 'Copy with new IDs') : s.origin.kind === 'ai' ? tx(`Criada com IA (${s.origin.model})`, `Created with AI (${s.origin.model})`) : s.origin.kind === 'game' ? tx(`Recriação não oficial de ${s.origin.gameTitle} (template ${s.origin.templateId} rev. ${s.origin.revision}, carreira ${s.origin.careerId}, modo ${s.origin.mode === 'faithful' ? 'fiel' : 'adaptado'})`, `Unofficial recreation of ${s.origin.gameTitle} (template ${s.origin.templateId} rev. ${s.origin.revision}, career ${s.origin.careerId}, ${s.origin.mode} mode)`) : tx('Criada no Career Studio', 'Created in Career Studio')}</dd>
            {s.lastExport && (
              <>
                <dt>{tx('Última exportação', 'Last export')}</dt>
                <dd>
                  {s.lastExport.path}
                  {s.lastExport.draft ? tx(' (rascunho)', ' (draft)') : ''}
                </dd>
              </>
            )}
          </dl>
          <div className="callout info" style={{ marginTop: 14 }}>
            <Icon name="shield" />
            <div>
              {tx('Editar nunca troca os IDs: o save do YARG depende do Id da campanha, dos capítulos e das músicas. Para uma campanha nova a partir desta, use', "Editing never changes the IDs: YARG's save depends on the Id of the campaign, the chapters and the songs. For a new campaign based on this one, use")}
              <b> {tx('Duplicar', 'Duplicate')}</b> {tx('na estante.', 'on the shelf.')}
            </div>
          </div>
        </div>
      </div>

      <div>
        <div className="section-title" style={{ marginTop: 0 }}>
          {tx('Arte do menu de carreira', 'Career menu art')}
        </div>
        <div className="bg-preview">
          {s.backgroundUrl && <div className="img" style={{ backgroundImage: `url("${s.backgroundUrl}")` }} />}
          <div className="yarg-tint" />
          <div className="yarg-text">
            <div className="t">{c.name || tx('Nome da campanha', 'Campaign name')}</div>
            <div className="d">{c.description}</div>
          </div>
          {!s.backgroundUrl && (
            <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'var(--muted)' }}>
              <div style={{ display: 'grid', justifyItems: 'center', gap: 8 }}>
                <Icon name="image" size={28} /> {tx('Sem imagem', 'No image')}
              </div>
            </div>
          )}
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn" onClick={() => void pickBg()}>
            <Icon name="image" /> {s.backgroundUrl ? tx('Trocar imagem', 'Change image') : tx('Escolher imagem', 'Choose image')}
          </button>
          {c.backgroundImageName && (
            <button className="btn ghost" onClick={() => void removeBg()}>
              {tx('Remover', 'Remove')}
            </button>
          )}
          <div className="spacer" />
          <span className="small muted">{c.backgroundImageName ?? ''}</span>
        </div>
        <p className="small muted">
          {tx(
            'Prévia aproximada: o YARG escurece e tinge a arte de azul-esverdeado e sobrepõe título e descrição na parte de cima. Deixe a área superior limpa. A referência real usa 1600×1440.',
            'Approximate preview: YARG darkens the art, tints it blue-green and overlays the title and description at the top. Keep the upper area clean. The real reference uses 1600×1440.',
          )}
        </p>

        <div className="section-title">{tx('Arte com IA (opcional)', 'AI art (optional)')}</div>
        {aiArt ? (
          <div className="panel panel-pad">
            <ArtPicker
              projectId={s.id}
              currentBackground={c.backgroundImageName ?? null}
              prompts={aiArt.concepts}
              imageReady={aiArt.imageReady}
              onChanged={(next) => ctx.setVm(next)}
            />
          </div>
        ) : (
          <div className="row">
            <button className="btn" onClick={() => void openAiArt()}>
              <Icon name="wand" /> {tx('Criar arte com IA', 'Create art with AI')}
            </button>
            <span className="small muted">{tx('Pela sua API de imagem ou copiando os prompts para um chatbot.', 'With your image API or by copying the prompts into a chatbot.')}</span>
          </div>
        )}
      </div>
    </div>
  );
}
