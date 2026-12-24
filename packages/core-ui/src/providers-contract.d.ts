export type ProviderCode = 'provider_key_refused' | 'provider_no_credit' | 'provider_busy' | 'provider_unavailable' | 'provider_unreachable' | 'provider_timeout' | 'provider_rejected' | 'provider_bad_answer' | 'provider_cut' | 'provider_gone' | 'provider_off' | 'provider_changed' | 'provider_vault_locked' | 'provider_needs_key' | 'provider_signin_ended' | 'provider_no_images';
export type CompanyState = 'available' | 'ready' | 'off' | 'locked' | 'needs_key' | 'changed' | 'gone';
export type RuleChange = 'address' | 'training' | 'retention' | 'forwarding' | 'regions' | 'pricing';
export type CompanyRules = { regions: string[]; retentionDays: number | null; trains: 'no' | 'opt-in' | 'opt-out' | 'yes'; forwards: boolean };
export type CompanyPricing = 'free' | 'free_plan' | 'usage' | 'paid';
export type Company = {
  id: string; name: string; state: CompanyState; /** How the owner is connected. */ way: 'key' | 'signin' | null; problem: 'provider_key_refused' | 'provider_no_credit' | 'provider_signin_ended' | null; changes: RuleChange[];
  before: (CompanyRules & { pricing: CompanyPricing }) | null; logo: string;
  info: { summary: string; maker: string; version: string; website: string; supportUrl: string; statusUrl: string; /** Empty when the company takes no keys. */ keyPageUrl: string; signIn: 'browser' | 'code' | null; privacy: CompanyRules & { policyUrl: string; termsUrl: string }; pricing: { model: CompanyPricing; url: string } } | null;
  models: { id: string; name: string }[]; modelCount: number; vaultItem: string | null;
};
export type SignInState = { state: 'waiting' | 'ready' | 'failed'; /** What to type on the company's page. */ code: string | null };
export const PROVIDER_CODES: readonly ProviderCode[];
export const PROVIDER_STATES: readonly CompanyState[];
export function providersRoute(path: string): boolean;
export function allowedProviders(method: string, path: string, body?: unknown): boolean;
export function providersResponse(path: string, status: number, body: unknown): Record<string, unknown>;
