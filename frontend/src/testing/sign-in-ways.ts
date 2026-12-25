import { SignInProvider, SignInWay } from '../app/core/models';

/** A way to sign in that may be removed, without a name or an email unless given. */
export function signInWay(provider: SignInProvider, extra: Partial<SignInWay> = {}): SignInWay {
  return {
    id: `way-${provider}`,
    provider,
    name: null,
    email: null,
    emailVerified: true,
    addedAt: '2026-12-03T10:00:00Z',
    current: false,
    removal: 'ALLOWED',
    removableAt: null,
    boardOpen: false,
    emailChanges: false,
    emailAfter: null,
    sameEmailAs: null,
    endsSignUpMessages: false,
    ...extra,
  };
}
