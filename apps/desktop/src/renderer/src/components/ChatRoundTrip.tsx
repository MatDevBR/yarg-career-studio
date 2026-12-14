/**
 * Modo copiar e colar (sem API): 1) copiar o prompt montado pelo app; 2) colar a resposta do chatbot.
 * O texto colado é lido e validado no processo principal; nada é executado.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { Icon } from './Icon';
import { useToast } from './ui';
import { fmtNumber, tx } from '../i18n';

export function ChatRoundTrip(props: {
  /** Muda quando o prompt precisa ser refeito (ex.: músicas ou opções diferentes). */
  promptKey: string;
  getPrompt: () => Promise<{ text: string; chars: number }>;
  /** Lança erro com mensagem amigável se a resposta não servir. */
  onImport: (text: string) => Promise<void>;
  importLabel: string;
  what: string;
  children?: ReactNode;
}) {
  const toast = useToast();
  const [prompt, setPrompt] = useState<{ text: string; chars: number } | null>(null);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState(false);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { getPrompt } = props;

  useEffect(() => {
    let alive = true;
    setPrompt(null);
    setPromptError(null);
    setCopied(false);
    getPrompt().then(
      (p) => alive && setPrompt(p),
      (e: unknown) => alive && setPromptError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.promptKey]);

  const copy = async () => {
    if (!prompt) return;
    try {
      await api.shell.copyText(prompt.text);
      setCopied(true);
      toast('ok', tx('Prompt copiado. Cole no chatbot de sua preferência.', 'Prompt copied. Paste it into the chatbot of your choice.'));
    } catch (e) {
      toast('err', e instanceof Error ? e.message : String(e));
    }
  };

  const doImport = async () => {
    setBusy(true);
    setError(null);
    try {
      await props.onImport(answer);
      setAnswer('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="chat-trip">
      <div className="chat-step">
        <span className="chat-n">1</span>
        <div className="chat-body">
          <b>
            {tx('Copie o prompt', 'Copy the prompt')} {props.what}
          </b>
          <div className="small muted">
            {tx('Cole numa conversa nova do ChatGPT, Gemini, Claude ou outro chatbot. Se ele tiver pesquisa na web, melhor ainda.', 'Paste it into a new conversation in ChatGPT, Gemini, Claude or another chatbot. If it has web search, even better.')}
          </div>
          {promptError ? (
            <div className="callout err" style={{ marginTop: 8 }}>
              <Icon name="alert" />
              <div>{promptError}</div>
            </div>
          ) : (
            <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: 'wrap' }}>
              <button className={`btn ${copied ? '' : 'primary'}`} disabled={!prompt} onClick={() => void copy()}>
                <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? tx('Copiado — copiar de novo', 'Copied — copy again') : tx('Copiar prompt', 'Copy prompt')}
              </button>
              <button className="btn ghost" disabled={!prompt} onClick={() => setPreview((v) => !v)}>
                {preview ? tx('Esconder', 'Hide') : tx('Ver o que será enviado', 'See what will be sent')}
              </button>
              {prompt && <span className="small muted">{tx(`${fmtNumber(prompt.chars)} caracteres`, `${fmtNumber(prompt.chars)} characters`)}</span>}
            </div>
          )}
          {preview && prompt && <pre className="chat-preview">{prompt.text}</pre>}
          {props.children}
        </div>
      </div>
      <div className="chat-step">
        <span className="chat-n">2</span>
        <div className="chat-body">
          <b>{tx('Cole aqui a resposta do chatbot', "Paste the chatbot's answer here")}</b>
          <div className="small muted">{tx('Pode colar a resposta inteira; o app procura o bloco JSON e confere tudo antes de usar.', 'You can paste the whole answer; the app finds the JSON block and checks everything before using it.')}</div>
          <textarea
            className="textarea mono"
            rows={7}
            style={{ marginTop: 8 }}
            value={answer}
            placeholder={'```json\n{ … }\n```'}
            onChange={(e) => {
              setAnswer(e.target.value);
              setError(null);
            }}
          />
          {error && (
            <div className="callout err" style={{ marginTop: 8 }}>
              <Icon name="alert" />
              <div>{error}</div>
            </div>
          )}
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn primary" disabled={busy || !answer.trim()} onClick={() => void doImport()}>
              <Icon name="download" size={15} /> {props.importLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
