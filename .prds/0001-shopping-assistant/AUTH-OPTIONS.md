# Dedun — sign-in options without password reset

Status: proposal, awaiting a decision · 2026-12-06. Facts come from the Supabase docs read on that date; items I could not confirm are marked.

## The real constraint is email, not the reset

Magic links and email codes need the same thing as a password reset: Supabase sending an email. Supabase's built-in sender only delivers to members of the project's team and sends 2 emails an hour ([SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [limits](https://supabase.com/docs/guides/auth/rate-limits)). Resend needs a domain you own. So dropping the reset does not by itself remove the problem; only choices that avoid email, or a sender that works without a domain, do.

## Options

| Option | Needs email? | How it works | Good | Bad |
|---|---|---|---|---|
| **A. Google sign-in** | No | One "Continuar con Google" button creates and signs in the user ([guide](https://supabase.com/docs/guides/auth/social-login/auth-google)) | No passwords, no reset, verified email, name and photo come with it, fewest screens | Needs a Google account; one-time setup in Google Cloud; the consent screen shows the `supabase.co` address unless you add a custom domain |
| **B. Email code (OTP)** | Yes | Enter email, receive a 6-digit code, type it ([guide](https://supabase.com/docs/guides/auth/passwordless-login/auth-email-otp)). Works for sign-up and sign-in with one flow | No passwords, no reset, no link problems on a phone | Needs a working sender (below); one email per login on a new device |
| **C. Magic link** | Yes | Same flow, but the email holds a link | One tap | Same sender need as B. Links work once and expire in 1 hour. With the PKCE flow the link must open in the browser that asked for it (my understanding; the page does not cover it), which fails when the mail app opens its own browser |
| **D. Email and password, confirmation off, no reset** | No | Supabase can turn confirmation off ([docs](https://supabase.com/docs/guides/auth/auth-email)) | Zero email | Emails are unverified; anyone can register any address; a forgotten password means you reset it by hand in the Supabase dashboard; open sign-up needs a CAPTCHA or an invite code |
| **E. Passkeys** | No | Supabase passkeys, beta since May 2026 | Modern and phishing-resistant | Documented as experimental; the API may change |
| **F. Phone SMS code** | No | Text message | Familiar | SMS costs money and needs a provider |

## Senders that work without a domain (for B and C)

- **Gmail SMTP.** Supabase accepts any SMTP server. A Gmail account with an app password works; mail comes from your Gmail address. Google's sending limits apply and I have not checked them.
- **A subdomain of a domain you already own**, such as `yorokobu.com.ar` if it is yours, verified in Resend.
- Supabase's built-in sender, for you and invited team members only.

## Recommendation

1. **Start with Google sign-in (A).** It removes passwords, reset, confirmation emails and sign-up abuse in one move, and it is the smallest thing to build. Sign-up and sign-in become the same button.
2. **Add the email code (B) later**, once a sender exists, for people without Google. Keep it behind the same login screen.
3. Do not build C, D or E now.

Open points to check before building A: whether Google's "testing" mode for the consent screen limits who can sign in, and what publishing it requires (the Supabase page does not say). You would also need to create the Google Cloud project and OAuth client; I can list the exact steps.

## What changes in the plan if A is chosen

| Item | Change |
|---|---|
| PTS section 11 | Sign-up page and password pages go away. One login screen. Profile name and photo come from Google; the user can still edit the name and theme |
| `D-01` | Design one login screen (Google button, plain text about privacy) instead of sign-up, login, reset and update password |
| `DEV-01` | "Add sign-in with Google": callback route, session with `@supabase/ssr`, route protection, sign-out |
| `I-04` | Replace the Resend task with the Google Cloud OAuth client and the Supabase Google provider. Email sender deferred |
| `I-05` | Create the profile row from the Google data when a user first signs in |
| `DEV-02` | Profile page without password reset or email change; keeps name, theme and optional avatar |
| `Q-02` | Test sessions with a user created through the Supabase admin API; Google's own screen cannot be automated |
| New, later | "Add email code sign-in", blocked by a working sender |

If B with Gmail SMTP is chosen instead: `I-04` configures Gmail SMTP, `D-01` designs an email screen and a code screen, and `DEV-01` calls `signInWithOtp` and `verifyOtp`. Everything else above stays.

## Decision needed

1. A, B, or A then B?
2. If A: create the Google Cloud project, or should I list the steps?
