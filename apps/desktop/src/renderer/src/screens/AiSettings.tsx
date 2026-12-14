import { useEffect, useState } from 'react';
import type { AiSettings, AiStatusDTO, AiUsageEntry, CoverSourceStatusDTO, PriceEntry, ProviderId } from '@ycs/services';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { Field, fmtDate, useAction } from '../components/ui';
import { fmtUsd } from '../components/ai';
import { locale, tx, type Locale } from '../i18n';
import { AboutCard } from '../components/Updates';
import { SteamGridDbAutoToggle, SteamGridDbHelp, SteamGridDbKeyCard } from '../components/CoverSearch';
import { ChartSourcesCard } from '../components/ChartSourcesSettings';

const TEXT_PROVIDERS: ProviderId[] = ['anthropic', 'openai', 'gemini'];
const IMAGE_PROVIDERS: ('openai' | 'gemini')[] = ['openai', 'gemini'];
const KEY_HELP: Record<ProviderId, string> = {
  anthropic: 'console.anthropic.com → API Keys',
  openai: 'platform.openai.com → API keys',
  gemini: 'aistudio.google.com → Get API key',
};

export function AiSettingsScreen() {
  const run = useAction();
  const [st, setSt] = useState<AiStatusDTO | null>(null);
  const [models, setModels] = useState<Record<string, string[]>>({});
  const [usage, setUsage] = useState<AiUsageEntry[]>([]);

  useEffect(() => {
    void run(async () => {
      setSt(await api.ai.status());
      setUsage(await api.ai.usage());
    });
  }, [run]);

  if (!st) return <div className="loading">{tx('Carregando…', 'Loading…')}</div>;
  const s = st.settings;
  const save = async (patch: Partial<AiSettings>) => {
    const next = await run(() => api.ai.saveSettings(patch));
    if (next) setSt(next);
  };
  const configured = (p: ProviderId) => st.keys.find((k) => k.provider === p)?.configured ?? false;

  const test = async (p: ProviderId, kind: 'text' | 'image') => {
    const r = await run(() => api.ai.testKey(p, kind));
    if (!r) return;
    if (r.ok) {
      setModels((m) => ({ ...m, [`${kind}:${p}`]: r.models }));
      setUsage(await api.ai.usage());
    }
    return r;
  };

  return (
    <div className="page" style={{ maxWidth: 1000 }}>
      <div className="page-head">
        <div>
          <h1>{tx('Configurações', 'Settings')}</h1>
          <p>{tx('Idioma, versão e atualizações do app, capas de jogos e o modo IA (opcionais).', 'App language, version and updates, game covers and the AI mode (optional).')}</p>
        </div>
      </div>

      <LanguageCard />
      <AboutCard />
      <CoverKeyCard />
      <ChartSourcesCard />

      <div className="section-title">{tx('IA (opcional)', 'AI (optional)')}</div>
      <p className="small muted" style={{ marginTop: -4 }}>
        {tx('O modo manual continua funcionando sem nada disto, offline.', 'Manual mode keeps working without any of this, offline.')}
      </p>

      {!st.secureStorage && (
        <div className="callout err" style={{ marginBottom: 18 }}>
          <Icon name="alert" />
          <div>{tx('O Windows não ofereceu armazenamento seguro de credenciais nesta sessão. Por segurança, o app não salva chaves de API.', 'Windows did not provide secure credential storage in this session. For safety, the app does not save API keys.')}</div>
        </div>
      )}

      <div className="callout ok" style={{ marginBottom: 12 }}>
        <Icon name="check" />
        <div>
          <strong>{tx('Não tem API? Não precisa.', "No API? You don't need one.")}</strong> {tx('Em', 'In')} <a href="#/ai/new">{tx('Criar com IA', 'Create with AI')}</a>{' '}
          {tx('e em', 'and in')} <a href="#/contexts">{tx('Contextos de banda', 'Band contexts')}</a>,{' '}
          {tx(
            'escolha “Chatbot (copiar e colar)”: o app monta o prompt, você cola no ChatGPT, Gemini ou Claude e cola a resposta de volta. Tudo é conferido antes de usar.',
            'choose “Chatbot (copy and paste)”: the app builds the prompt, you paste it into ChatGPT, Gemini or Claude and paste the answer back. Everything is checked before use.',
          )}
        </div>
      </div>
      <div className="callout info" style={{ marginBottom: 22 }}>
        <Icon name="info" />
        <div>
          {tx('Use a', 'Use')} <strong>{tx('sua própria chave de API', 'your own API key')}</strong>.{' '}
          {tx(
            'Assinaturas como ChatGPT Plus ou Claude Pro não incluem saldo de API: o uso é cobrado pelo provedor na sua conta de desenvolvedor. A chave fica criptografada pelo Windows neste computador, nunca aparece na tela depois de salva e nunca entra em exportações.',
            "Subscriptions like ChatGPT Plus or Claude Pro do not include API credit: usage is billed by the provider on your developer account. The key is encrypted by Windows on this computer, is never shown on screen after it is saved and never goes into exports.",
          )}
        </div>
      </div>

      <div className="section-title">{tx('Chaves de API', 'API keys')}</div>
      <div className="panel">
        {st.keys.map((k) => (
          <KeyRow key={k.provider} status={k} help={KEY_HELP[k.provider]} disabled={!st.secureStorage} onChange={setSt} onTest={() => test(k.provider, 'text')} />
        ))}
      </div>

      <div className="section-title">{tx('Texto (contexto da banda e plano da campanha)', 'Text (band context and campaign plan)')}</div>
      <div className="panel panel-pad ai-form">
        <Field label={tx('Provedor', 'Provider')}>
          <select className="input" value={s.text.provider ?? ''} onChange={(e) => void save({ text: { ...s.text, provider: (e.target.value || null) as never } })}>
            <option value="">{tx('— escolha —', '— choose —')}</option>
            {TEXT_PROVIDERS.map((p) => (
              <option key={p} value={p} disabled={!configured(p)}>
                {st.keys.find((k) => k.provider === p)!.label}
                {configured(p) ? '' : tx(' (sem chave)', ' (no key)')}
              </option>
            ))}
          </select>
        </Field>
        {s.text.provider && (
          <ModelPicker
            value={s.text.models[s.text.provider] ?? ''}
            options={models[`text:${s.text.provider}`]}
            onLoad={() => void test(s.text.provider!, 'text')}
            onChange={(m) => void save({ text: { ...s.text, models: { ...s.text.models, [s.text.provider!]: m } } })}
            hint={s.text.provider === 'anthropic' ? tx('Padrão: claude-opus-5-5. Sonnet 5.5 e Haiku 5.5 custam menos.', 'Default: claude-opus-5-5. Sonnet 5.5 and Haiku 5.5 cost less.') : tx('Clique em "Listar" para ver os modelos disponíveis na sua conta.', 'Click "List" to see the models available in your account.')}
          />
        )}
        <Field label={tx('Idioma dos textos da campanha', 'Language of the campaign texts')}>
          <input className="input" defaultValue={s.language} onBlur={(e) => e.target.value !== s.language && void save({ language: e.target.value })} />
        </Field>
      </div>

      <div className="section-title">{tx('Contexto da banda', 'Band context')}</div>
      <div className="panel panel-pad ai-form">
        <Field label={tx('Modo padrão', 'Default mode')} hint={tx('Pode ser trocado a cada geração.', 'Can be changed on each generation.')}>
          <div className="row" style={{ gap: 6 }}>
            {(['fast', 'smart', 'deep'] as const).map((m) => (
              <button key={m} className={`chip ${s.contextMode === m ? 'active' : ''}`} onClick={() => void save({ contextMode: m })}>
                {MODE_INFO[m].label}
              </button>
            ))}
          </div>
        </Field>
        <div className="small muted">{MODE_INFO[s.contextMode].text}</div>
        <label className="checkbox" style={{ marginTop: 12 }}>
          <input type="checkbox" checked={s.allowWebSearch} onChange={(e) => void save({ allowWebSearch: e.target.checked })} />
          {tx('Permitir que a IA pesquise na web sobre a banda (modos Inteligente e Aprofundado)', 'Allow the AI to search the web about the band (Smart and Deep modes)')}
        </label>
        <div className="small muted" style={{ marginLeft: 23 }}>
          {tx('Só o nome do artista e dos álbuns/músicas vão para a busca. As fontes encontradas ficam salvas no contexto para você conferir.', 'Only the names of the artist and the albums/songs go into the search. The sources found are saved in the context for you to check.')}
        </div>
        <div className="row" style={{ gap: 16, marginTop: 12 }}>
          <Field label={tx('Máx. buscas (Inteligente)', 'Max searches (Smart)')}>
            <input className="input" type="number" min={1} max={30} defaultValue={s.webSearchMaxUses.smart} onBlur={(e) => void save({ webSearchMaxUses: { ...s.webSearchMaxUses, smart: Number(e.target.value) } })} />
          </Field>
          <Field label={tx('Máx. buscas (Aprofundado)', 'Max searches (Deep)')}>
            <input className="input" type="number" min={1} max={30} defaultValue={s.webSearchMaxUses.deep} onBlur={(e) => void save({ webSearchMaxUses: { ...s.webSearchMaxUses, deep: Number(e.target.value) } })} />
          </Field>
        </div>
      </div>

      <div className="section-title">{tx('Imagens (arte de fundo)', 'Images (background art)')}</div>
      <div className="panel panel-pad ai-form">
        <Field label={tx('Provedor', 'Provider')}>
          <select className="input" value={s.image.provider ?? ''} onChange={(e) => void save({ image: { ...s.image, provider: (e.target.value || null) as never } })}>
            <option value="">{tx('— nenhum (só importar arte própria) —', '— none (only import your own art) —')}</option>
            {IMAGE_PROVIDERS.map((p) => (
              <option key={p} value={p} disabled={!configured(p)}>
                {st.keys.find((k) => k.provider === p)!.label}
                {configured(p) ? '' : tx(' (sem chave)', ' (no key)')}
              </option>
            ))}
          </select>
        </Field>
        {s.image.provider && (
          <>
            <ModelPicker
              value={s.image.models[s.image.provider] ?? ''}
              options={models[`image:${s.image.provider}`]}
              onLoad={() => void test(s.image.provider!, 'image')}
              onChange={(m) => void save({ image: { ...s.image, models: { ...s.image.models, [s.image.provider!]: m } } })}
              hint={tx('Clique em &quot;Listar&quot; para ver os modelos de imagem da sua conta.', 'Click "List" to see the image models in your account.')}
            />
            {s.image.provider === 'openai' && (
              <Field label={tx('Tamanho (OpenAI)', 'Size (OpenAI)')} hint={tx('1536x1024 é suportado por todos os modelos GPT Image. Outros tamanhos dependem do modelo.', '1536x1024 is supported by all GPT Image models. Other sizes depend on the model.')}>
                <input className="input" defaultValue={s.image.size} onBlur={(e) => e.target.value !== s.image.size && void save({ image: { ...s.image, size: e.target.value } })} />
              </Field>
            )}
            {s.image.provider === 'gemini' && <div className="small muted">{tx('O Gemini gera em proporção 16:9.', 'Gemini generates in a 16:9 ratio.')}</div>}
          </>
        )}
      </div>

      <div className="section-title">{tx('Custos', 'Costs')}</div>
      <div className="panel panel-pad ai-form">
        <Field label={tx('Limite por execução (US$)', 'Limit per run (US$)')} hint={tx('Antes de cada geração o app mostra a estimativa. Acima do limite, só roda com sua confirmação. Vazio = sem limite.', 'Before each generation the app shows the estimate. Above the limit, it only runs with your confirmation. Empty = no limit.')}>
          <input
            className="input"
            type="number"
            step="0.1"
            min={0}
            defaultValue={s.maxUsdPerRun ?? ''}
            onBlur={(e) => void save({ maxUsdPerRun: e.target.value === '' ? null : Number(e.target.value) })}
          />
        </Field>
        <PriceTable settings={s} builtin={st.builtinPrices} onSave={(prices) => void save({ prices })} />
      </div>

      <div className="section-title">{tx('Uso recente', 'Recent usage')}</div>
      <div className="panel">
        {usage.length === 0 && <div className="empty small" style={{ padding: 20 }}>{tx('Nenhuma chamada ainda.', 'No calls yet.')}</div>}
        {usage.slice(0, 15).map((u, i) => (
          <div className="issue" key={i} style={{ gridTemplateColumns: '130px 1fr auto' }}>
            <span className="small muted">{fmtDate(u.at)}</span>
            <span className="small">
              <b>{USAGE_KIND[u.kind]}</b> · {u.provider} {u.model} {u.inputTokens + u.outputTokens > 0 && `· ${u.inputTokens + u.outputTokens} tokens`}
              {u.webSearches > 0 && tx(` · ${u.webSearches} busca(s)`, ` · ${u.webSearches} search(es)`)}
              {u.images > 0 && tx(` · ${u.images} imagem`, ` · ${u.images} image(s)`)}
              {!u.ok && <span style={{ color: 'var(--err)' }}> · {tx('falhou', 'failed')} ({u.error})</span>}
            </span>
            <span className="small mono">{u.ok ? fmtUsd(u.usd) : ''}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const USAGE_KIND: Record<AiUsageEntry['kind'], string> = {
  test: tx('Teste de chave', 'Key test'),
  'dossier-research': tx('Pesquisa da banda', 'Band research'),
  'dossier-structure': tx('Contexto da banda', 'Band context'),
  plan: tx('Plano de campanha', 'Campaign plan'),
  image: tx('Arte', 'Art'),
};

export const MODE_INFO = {
  fast: {
    label: tx('Rápido', 'Fast'),
    text: tx(
      'Usa os metadados das suas charts e o conhecimento do próprio modelo. Mais barato; pode errar detalhes de bandas pequenas ou recentes.',
      "Uses your charts' metadata and the model's own knowledge. Cheaper; may get details of small or recent bands wrong.",
    ),
  },
  smart: {
    label: tx('Inteligente', 'Smart'),
    text: tx(
      'Como o Rápido, mas pesquisa na web só as lacunas (eras incertas, álbuns sem era) — se você permitir. Recomendado.',
      'Like Fast, but searches the web only for the gaps (uncertain eras, albums without an era) — if you allow it. Recommended.',
    ),
  },
  deep: {
    label: tx('Aprofundado', 'Deep'),
    text: tx('Pesquisa completa: discografia, eras, evolução, estética, temas e marcos. Mais caro e demorado.', 'Complete research: discography, eras, evolution, aesthetics, themes and milestones. More expensive and slower.'),
  },
};

/** Chave do SteamGridDB para as capas das Carreiras de jogos (opcional). */
function CoverKeyCard() {
  const [st, setSt] = useState<CoverSourceStatusDTO | null>(null);
  useEffect(() => {
    api.covers.status().then(setSt).catch(() => setSt(null));
  }, []);
  if (!st) return null;
  return (
    <>
      <div className="section-title">{tx('Capas de jogos (SteamGridDB, opcional)', 'Game covers (SteamGridDB, optional)')}</div>
      <div className="panel">
        <SteamGridDbKeyCard status={st} onChange={setSt} />
        <div className="panel-pad" style={{ paddingTop: 10, display: 'grid', gap: 12 }}>
          <SteamGridDbAutoToggle status={st} onChange={setSt} />
          <SteamGridDbHelp keyPage={st.keyPage} />
        </div>
      </div>
    </>
  );
}

/** Idioma do app. Trocar grava a escolha e recarrega a janela (as mensagens do main também mudam). */
function LanguageCard() {
  const run = useAction();
  const current = locale();
  const change = async (next: Locale) => {
    if (next === current) return;
    const ok = await run(() => api.app.setLocale(next));
    if (ok) location.reload();
  };
  return (
    <>
      <div className="section-title">Idioma / Language</div>
      <div className="panel panel-pad ai-form">
        <Field
          label={tx('Idioma do app', 'App language')}
          hint={tx(
            'Muda toda a interface, as mensagens e os prompts de IA. Campanhas já criadas não são alteradas.',
            'Changes the whole interface, the messages and the AI prompts. Campaigns already created are not changed.',
          )}
        >
          <div className="row" style={{ gap: 6 }}>
            {(
              [
                ['pt-BR', 'Português (Brasil)'],
                ['en', 'English'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} className={`chip ${current === id ? 'active' : ''}`} onClick={() => void change(id)}>
                {label}
              </button>
            ))}
          </div>
        </Field>
      </div>
    </>
  );
}

function KeyRow(props: { status: AiStatusDTO['keys'][number]; help: string; disabled: boolean; onChange: (s: AiStatusDTO) => void; onTest: () => Promise<{ ok: boolean; error: string | null } | undefined> }) {
  const run = useAction();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const k = props.status;
  return (
    <div className="issue" style={{ gridTemplateColumns: '190px 1fr auto', alignItems: 'center' }}>
      <div>
        <div style={{ fontWeight: 600 }}>{k.label}</div>
        <div className="small muted">{props.help}</div>
      </div>
      <div>
        {editing ? (
          <input
            className="input mono"
            type="password"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder={tx('Cole a chave aqui', 'Paste the key here')}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        ) : k.configured ? (
          <span className="pill ok">
            <span className="dot" /> {tx('configurada', 'configured')} <span className="mono">{k.hint}</span>
          </span>
        ) : (
          <span className="muted small">{tx('sem chave', 'no key')}</span>
        )}
        {result && <div className="small" style={{ marginTop: 4, color: result.startsWith('✓') ? 'var(--ok)' : 'var(--err)' }}>{result}</div>}
      </div>
      <div className="row" style={{ gap: 6 }}>
        {editing ? (
          <>
            <button
              className="btn primary sm"
              disabled={!value.trim()}
              onClick={async () => {
                const s = await run(() => api.ai.setKey(k.provider, value), tx('Chave salva com segurança.', 'Key saved securely.'));
                if (s) {
                  props.onChange(s);
                  setEditing(false);
                  setValue('');
                }
              }}
            >
              {tx('Salvar', 'Save')}
            </button>
            <button className="btn ghost sm" onClick={() => (setEditing(false), setValue(''))}>
              {tx('Cancelar', 'Cancel')}
            </button>
          </>
        ) : (
          <>
            <button className="btn sm" disabled={props.disabled} onClick={() => setEditing(true)}>
              {k.configured ? tx('Trocar', 'Change') : tx('Adicionar', 'Add')}
            </button>
            {k.configured && (
              <>
                <button
                  className="btn sm"
                  onClick={async () => {
                    setResult(tx('Testando…', 'Testing…'));
                    const r = await props.onTest();
                    setResult(r ? (r.ok ? tx('✓ Chave aceita pelo provedor.', '✓ Key accepted by the provider.') : r.error) : null);
                  }}
                >
                  {tx('Testar', 'Test')}
                </button>
                <button
                  className="btn ghost sm danger"
                  onClick={async () => {
                    const s = await run(() => api.ai.removeKey(k.provider), tx('Chave removida.', 'Key removed.'));
                    if (s) props.onChange(s);
                  }}
                >
                  {tx('Remover', 'Remove')}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ModelPicker(props: { value: string; options: string[] | undefined; onLoad: () => void; onChange: (m: string) => void; hint: string }) {
  const [custom, setCustom] = useState(props.value);
  useEffect(() => setCustom(props.value), [props.value]);
  const list = props.options;
  return (
    <Field label={tx('Modelo', 'Model')} hint={props.hint}>
      <div className="row" style={{ gap: 6 }}>
        {list && list.length > 0 ? (
          <select className="input" value={list.includes(props.value) ? props.value : ''} onChange={(e) => e.target.value && props.onChange(e.target.value)}>
            <option value="">{props.value && !list.includes(props.value) ? tx(`${props.value} (não listado)`, `${props.value} (not listed)`) : tx('— escolha —', '— choose —')}</option>
            {list.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        ) : (
          <input className="input mono" value={custom} placeholder={tx('nome do modelo', 'model name')} onChange={(e) => setCustom(e.target.value)} onBlur={() => custom !== props.value && custom && props.onChange(custom)} />
        )}
        <button className="btn sm" onClick={props.onLoad}>
          <Icon name="search" size={14} /> {tx('Listar', 'List')}
        </button>
      </div>
    </Field>
  );
}

function PriceTable(props: { settings: AiSettings; builtin: PriceEntry[]; onSave: (p: PriceEntry[]) => void }) {
  const s = props.settings;
  const models = [
    ...new Set(
      [
        s.text.provider ? s.text.models[s.text.provider] : undefined,
        s.image.provider ? s.image.models[s.image.provider] : undefined,
      ].filter((m): m is string => !!m),
    ),
  ];
  const priceOf = (m: string) => s.prices.find((p) => p.model === m) ?? props.builtin.find((p) => p.model === m);
  const update = (model: string, field: keyof Pick<PriceEntry, 'inputPerMTok' | 'outputPerMTok' | 'perImage' | 'perWebSearch'>, raw: string) => {
    const cur = s.prices.find((p) => p.model === model) ?? { ...(props.builtin.find((p) => p.model === model) ?? {}), provider: (s.text.provider ?? 'openai') as PriceEntry['provider'], model, source: tx('informado por você', 'entered by you'), userDefined: true };
    const next: PriceEntry = { ...cur, source: tx('informado por você', 'entered by you'), userDefined: true };
    if (raw === '') delete next[field];
    else next[field] = Number(raw);
    props.onSave([...s.prices.filter((p) => p.model !== model), next]);
  };
  if (models.length === 0) return <div className="small muted">{tx('Escolha os modelos acima para ver/informar preços.', 'Choose the models above to see/enter prices.')}</div>;
  return (
    <div style={{ marginTop: 12 }}>
      <div className="small muted" style={{ marginBottom: 6 }}>
        {tx(
          'Preços usados na estimativa (US$). Só os da Anthropic vêm verificados; para os outros, informe os valores da página de preços do provedor — sem eles a prévia mostra tokens, mas não dólares.',
          "Prices used in the estimate (US$). Only Anthropic's come verified; for the others, enter the values from the provider's pricing page — without them the preview shows tokens, but not dollars.",
        )}
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>{tx('Modelo', 'Model')}</th>
            <th>{tx('Entrada / 1M tokens', 'Input / 1M tokens')}</th>
            <th>{tx('Saída / 1M tokens', 'Output / 1M tokens')}</th>
            <th>{tx('Por imagem', 'Per image')}</th>
            <th>{tx('Por busca', 'Per search')}</th>
            <th>{tx('Origem', 'Origin')}</th>
          </tr>
        </thead>
        <tbody>
          {models.map((m) => {
            const p = priceOf(m);
            const cell = (f: 'inputPerMTok' | 'outputPerMTok' | 'perImage' | 'perWebSearch') => (
              <td>
                <input className="input sm" type="number" step="0.001" min={0} defaultValue={p?.[f] ?? ''} onBlur={(e) => String(p?.[f] ?? '') !== e.target.value && update(m, f, e.target.value)} />
              </td>
            );
            return (
              <tr key={m}>
                <td className="mono small">{m}</td>
                {cell('inputPerMTok')}
                {cell('outputPerMTok')}
                {cell('perImage')}
                {cell('perWebSearch')}
                <td className="small muted">{p?.source ?? tx('desconhecido', 'unknown')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
