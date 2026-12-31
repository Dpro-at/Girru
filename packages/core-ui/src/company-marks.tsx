/** Companies from the Store as every screen draws them: the logo at any size, the name, and "company · model". */
import { createContext, useContext, useEffect, useState } from 'react';
import type { SessionClient } from './session';
import type { ModelOption } from './conversations';

/** The signed-in session, so a logo can be read wherever a mark is drawn. */
export const CompanyClient = createContext<SessionClient | null>(null);

const names = new Map<string, string>();
/** Keeps the names last seen, for places that only know a model id. */
export function rememberCompanies(list: readonly { id: string; name: string }[]): void { for (const c of list) names.set(c.id, c.name); }
export const companyName = (id: string): string => names.get(id) ?? id;

/** `provider:<company>/<model>` in its two parts, or null for every other model id. */
export function companyParts(model: string): { company: string; model: string } | null {
  const m = /^provider:([a-z][a-z0-9-]{1,31})\/(.+)$/.exec(model);
  return m ? { company: m[1], model: m[2] } : null;
}
export function companyModel(model: string, models: readonly ModelOption[]): { company: string; name: string; label: string } | null {
  const p = companyParts(model); if (!p) return null;
  const known = models.find(m => m.id === model) ?? models.find(m => m.company === p.company);
  return { company: p.company, name: known?.companyName ?? companyName(p.company), label: known?.id === model ? known.label : p.model.split('/').pop()! };
}

type Logo = { light: string; dark?: string };
const logos = new Map<string, Promise<Logo | null>>();
/** A new logo in the Store replaces the kept one (`v` is its checksum). */
const versions = new Map<string, string>();
export function rememberLogo(id: string, v: string): void {
  if (versions.has(id) && versions.get(id) !== v) for (const s of ['large', 'small']) logos.delete(`${id}/${s}`);
  versions.set(id, v);
}
function loadLogo(client: SessionClient, id: string, size: 'large' | 'small'): Promise<Logo | null> {
  const key = `${id}/${size}`, hit = logos.get(key); if (hit) return hit;
  const work = client.request({ method: 'GET', path: `/api/providers/${id}/logo/${size}` } as never).then(r => {
    const b = r.body as { type?: string; data?: string; dark?: string } | null;
    return r.status === 200 && b?.type === 'image/png' && b.data ? { light: `data:image/png;base64,${b.data}`, ...(b.dark ? { dark: `data:image/png;base64,${b.dark}` } : {}) } : null;
  }).catch(() => null);
  logos.set(key, work);
  // A logo that could not be read is asked for again the next time it is drawn.
  void work.then(l => { if (!l) logos.delete(key); });
  return work;
}

/** The company's logo (MP6: 88, 52, 36, 28, 22, 14); its first letter until the picture is there. */
export function CompanyMark({ id, size = 14 }: { id: string; size?: number }) {
  const client = useContext(CompanyClient), [logo, setLogo] = useState<Logo | null>(null);
  const v = versions.get(id);
  useEffect(() => {
    if (!client) return;
    let gone = false; void loadLogo(client, id, size > 48 ? 'large' : 'small').then(l => { if (!gone) setLogo(l); });
    return () => { gone = true; };
  }, [client, id, size > 48, v]);
  const box = { inlineSize: size, blockSize: size, fontSize: Math.round(size * .55) };
  if (!logo) return <span className="company-mark" data-letter aria-hidden="true" style={box}>{companyName(id).slice(0, 1).toUpperCase()}</span>;
  return <span className="company-mark" aria-hidden="true" style={box}><img src={logo.light} alt="" data-for={logo.dark ? 'light' : undefined}/>{logo.dark && <img src={logo.dark} alt="" data-for="dark"/>}</span>;
}
