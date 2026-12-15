/**
 * Apoiar o desenvolvimento: página estática com o link do GitHub Sponsors e um QR code gerado
 * localmente (funciona offline). Não verifica contribuições nem libera nada: o app é todo gratuito.
 */
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { useAction } from '../components/ui';
import { tx } from '../i18n';
import { SPONSOR_URL } from '../../../shared/support';

export function SupportScreen() {
  const run = useAction();
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    void QRCode.toString(SPONSOR_URL, { margin: 1, errorCorrectionLevel: 'M' })
      .then((svg) => setQr(`data:image/svg+xml,${encodeURIComponent(svg)}`))
      .catch(() => setQr(null));
  }, []);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{tx('Apoiar o desenvolvimento', 'Support Development')}</h1>
          <p>{tx('Uma forma opcional de apoiar quem faz o Career Studio.', 'An optional way to support the person who makes Career Studio.')}</p>
        </div>
      </div>

      <div className="support">
        <div className="panel panel-pad support-text">
          <p>
            {tx(
              'O YARG Career Studio é desenvolvido de forma independente por um desenvolvedor brasileiro, no tempo livre. Se ele faz parte da sua diversão com o YARG e você quiser ajudar a manter o desenvolvimento, qualquer contribuição, de qualquer valor, é muito bem-vinda.',
              'YARG Career Studio is developed independently by a Brazilian developer, in their free time. If it is part of your fun with YARG and you would like to help keep development going, any contribution, of any amount, is very welcome.',
            )}
          </p>
          <div className="callout ok">
            <Icon name="check" />
            <div>
              <strong>{tx('O app continua completamente gratuito e open source.', 'The app stays completely free and open source.')}</strong>{' '}
              {tx(
                'Não existe versão paga, recurso bloqueado, anúncio ou vantagem para quem contribui. Nada no app depende de contribuição.',
                'There is no paid version, locked feature, ad or perk for contributors. Nothing in the app depends on a contribution.',
              )}
            </div>
          </div>
          <p className="muted small">
            {tx(
              'As contribuições apoiam o desenvolvimento do software. Elas não pagam músicas, charts ou downloads, que o app não vende nem distribui.',
              'Contributions support the development of the software. They do not pay for songs, charts or downloads, which the app neither sells nor distributes.',
            )}
          </p>
          <div>
            <button className="btn primary" onClick={() => void run(() => api.shell.openExternal(SPONSOR_URL))}>
              <Icon name="heart" /> {tx('Patrocinar no GitHub', 'Sponsor on GitHub')}
            </button>
          </div>
        </div>

        <div className="panel panel-pad support-qr">
          {qr ? <img src={qr} width={180} height={180} alt={tx('QR code do GitHub Sponsors', 'GitHub Sponsors QR code')} /> : <div className="support-qr-empty" />}
          <div className="muted small">{tx('Aponte a câmera do celular', 'Point your phone camera')}</div>
          <div className="support-url">{SPONSOR_URL.replace(/^https:\/\//, '')}</div>
        </div>
      </div>
    </div>
  );
}
