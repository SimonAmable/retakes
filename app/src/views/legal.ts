// Privacy policy and terms for a hosted instance. The operator's name, contact address and
// governing law come from env vars (OPERATOR_NAME, CONTACT_EMAIL, LEGAL_JURISDICTION) so a
// self-hosted copy can state its own. These are a plain-language starting point, not legal advice.
import { html } from "../lib/html";
import { docShell } from "./docshell";

export const LEGAL_UPDATED = "28 November 2026";

type Operator = { brand: string; name: string; email: string | null; law: string | null };

export function operator(env: { OPERATOR_NAME?: string; CONTACT_EMAIL?: string; LEGAL_JURISDICTION?: string }): Operator {
  return {
    brand: "Retakes",
    name: env.OPERATOR_NAME?.trim() || `the operator of this Retakes instance`,
    email: env.CONTACT_EMAIL?.trim() || null,
    law: env.LEGAL_JURISDICTION?.trim() || null,
  };
}

const contact = (o: Operator) =>
  o.email ? html`<a href="mailto:${o.email}">${o.email}</a>` : html`<span class="todo" title="Set CONTACT_EMAIL">the contact address listed by the operator</span>`;

export function privacyPage(o: Operator) {
  return docShell({
    kicker: "Legal",
    title: "Privacy policy",
    art: "caustics",
    seed: 3,
    updated: LEGAL_UPDATED,
    lede: html`What ${o.brand} keeps about you, why, who else touches it, and how to get it back or deleted. In short: we keep what you upload so we can show it to you, projects are private unless you make them public, and we don't sell anything or run ad trackers.`,
    sections: [
      {
        id: "who",
        title: "Who we are",
        icon: "info",
        body: html`<p>This ${o.brand} service is run by ${o.name} ("we"), who decides how the data below is used. ${o.brand} is source-available software; if you run your own copy, you are the operator of that copy and this policy doesn't cover it.</p>`,
      },
      {
        id: "collect",
        title: "What we collect",
        icon: "layers",
        body: html`<div class="dgrid">
  <div class="dcard"><b>Your account</b><p>If you sign in with Google we receive and keep your Google account ID, display name and profile photo URL; we don't ask Google for your email address, contacts or anything else. If you create an account with a username and password, we keep the username, a salted hash of the password (never the password itself) and, if you give one, your email address, which we use only to help you recover your account and to contact you about the service.</p></div>
  <div class="dcard"><b>What you upload</b><p>Project titles and descriptions, the source files of each version, renders and the previews and posters made from them, version messages, the prompts you or your agent attach, and comments with their position in the frame.</p></div>
  <div class="dcard"><b>Sign-in credentials</b><p>A session cookie for the website (kept 30 days) and the CLI tokens you create, with their label and when each was last used. We store only a hash of each cookie and token, never the value itself.</p></div>
  <div class="dcard"><b>Usage needed to run the service</b><p>How much storage you use, for plan limits. Our hosting provider processes IP addresses and request details to deliver and protect the site.</p></div>
</div>
<p>Commands that analyse video (<code>retake watch</code>, <code>match</code>, <code>vdiff</code>) run on your computer and upload nothing. Only <code>retake push</code> and actions on the website send data to us.</p>`,
      },
      {
        id: "use",
        title: "How we use it",
        icon: "sparkle",
        body: html`<ul>
  <li>To store your projects and show them to you and to the people you share them with.</li>
  <li>To sign you in, keep your account secure and enforce plan limits.</li>
  <li>To fix problems and prevent abuse of the service.</li>
</ul>
<p>We don't sell personal data, don't use it for advertising, and don't use your videos, source or prompts to train AI models. We don't use analytics or advertising cookies. Where the law asks for a legal basis, ours is running the service you asked for (contract) and keeping it secure (legitimate interest).</p>`,
      },
      {
        id: "sharing",
        title: "Who can see your projects",
        icon: "lock",
        body: html`<p>New projects are <b>private</b>: only you can see them, and their files are served only to your signed-in account. A project becomes public only when you press <b>Make public</b> or push with <code>--public</code>.</p>
<p>A public project, with your username and avatar, can be seen by anyone and appears in Explore. Other people can fork or remix it, which copies that version into their own project. If you make a project private again, copies made while it was public stay with the people who made them.</p>`,
      },
      {
        id: "processors",
        title: "Services we rely on",
        icon: "server",
        body: html`<ul>
  <li><b>Cloudflare</b> hosts the app, its database and file storage, on servers in many countries.</li>
  <li><b>Google</b> handles sign-in if you choose "Continue with Google".</li>
  <li>If paid plans launch, a payment processor will handle card details; we will never see or store full card numbers, and this policy will name it first.</li>
</ul>
<p>We may disclose data if the law requires it, or to protect people or the service from harm.</p>`,
      },
      {
        id: "retention",
        title: "How long we keep it",
        icon: "history",
        body: html`<p>We keep your projects and account for as long as you have an account. On plans that don't keep every render at full quality, older full-quality renders are removed once newer versions arrive, and their previews stay. Expired sessions and sign-in codes stop working. When you ask us to delete a project or your account, we remove it from the live service promptly and from backups within 30 days, except where the law requires us to keep something longer.</p>`,
      },
      {
        id: "rights",
        title: "Your choices and rights",
        icon: "check",
        body: html`<p>You can see and download everything you uploaded at any time (the CLI can pull any of your versions), switch a project between private and public, and revoke CLI tokens in Settings. Depending on where you live, you may also have the right to access, correct, export or delete your data, or to object to how it's used. To do any of that, or to delete your account, contact us at ${contact(o)}. You can also complain to your local data protection authority; in Canada, that is the Office of the Privacy Commissioner of Canada.</p>`,
      },
      {
        id: "children",
        title: "Children",
        icon: "info",
        body: html`<p>${o.brand} isn't meant for children. You must be at least 13, or older if your country requires it, to use the service.</p>`,
      },
      {
        id: "changes",
        title: "Changes and contact",
        icon: "message",
        body: html`<p>If we change this policy we'll update the date at the top, and for significant changes we'll tell signed-in users before they apply. Questions: ${contact(o)}.</p>`,
      },
    ],
  });
}

export function termsPage(o: Operator) {
  return docShell({
    kicker: "Legal",
    title: "Terms of service",
    art: "silk",
    seed: 4,
    updated: LEGAL_UPDATED,
    lede: html`The rules for using this ${o.brand} service. You own what you upload; we host it for you; public projects can be forked by others. By creating an account or using the service you agree to these terms.`,
    sections: [
      {
        id: "service",
        title: "The service",
        icon: "info",
        body: html`<p>${o.brand} stores versions of videos made with AI agents, along with their source, renders, prompts and comments. It's run by ${o.name} ("we"). The ${o.brand} software is source available under the PolyForm Noncommercial License 1.0.0, which lets you run and change it for personal and other noncommercial use; selling it or using it commercially needs a separate licence from us. That licence covers the code; these terms cover your use of this hosted service.</p>`,
      },
      {
        id: "accounts",
        title: "Your account",
        icon: "lock",
        body: html`<ul>
  <li>You sign in with a Google account or a username and password, and must be at least 13, or older if your country requires it.</li>
  <li>Keep your password secret. Accounts can't be shared between people.</li>
  <li>You're responsible for activity under your account, including anything an AI agent does with a CLI token you created. Keep tokens secret and revoke any you no longer use.</li>
  <li>Tell us promptly if you think your account has been compromised.</li>
</ul>`,
      },
      {
        id: "content",
        title: "Your content",
        icon: "file",
        body: html`<p>You keep ownership of everything you upload. You give us a worldwide, non-exclusive, royalty-free licence to store, copy, process (for example to make previews and posters) and display it, only as needed to run the service for you and the people you share it with. This licence ends when you delete the content, apart from backups and copies others made of public projects.</p>
<p>You confirm you have the rights to everything you upload, including footage, music, fonts, logos and anyone's likeness, and that your content doesn't break the law or anyone else's rights.</p>`,
      },
      {
        id: "public",
        title: "Public projects, forks and remixes",
        icon: "fork",
        body: html`<p>Projects are private until you make them public. When you make a project public, you also allow every user of the service to view it, and to fork or remix it (copy its versions into their own project and build on them) within the service. Forks keep a link back to your project. Making a project private again stops new forks, but doesn't remove existing ones.</p>`,
      },
      {
        id: "acceptable-use",
        title: "Acceptable use",
        icon: "eye",
        body: html`<p>Don't use ${o.brand} to:</p>
<ul>
  <li>upload anything illegal, including child sexual abuse material, which we report to the authorities;</li>
  <li>infringe copyright, trademarks or other rights, or share someone's private information without permission;</li>
  <li>harass, threaten or deceive people, including deepfakes made to mislead or sexual content of real people without their consent;</li>
  <li>distribute malware, or probe, overload or get around the security or limits of the service;</li>
  <li>scrape the service at volume or resell it without our permission.</li>
</ul>
<p>We may remove content or suspend accounts that break these rules.</p>`,
      },
      {
        id: "copyright",
        title: "Copyright complaints",
        icon: "message",
        body: html`<p>If you believe content on ${o.brand} infringes your copyright, send ${contact(o)} the link, a description of your work, your contact details and a statement that you're the owner or authorised to act for them. We'll review it, remove infringing content and may close the accounts of repeat infringers. If your content was removed by mistake, you can reply with a counter-notice.</p>`,
      },
      {
        id: "plans",
        title: "Plans and payment",
        icon: "layers",
        body: html`<p>The free plan has the limits shown on the Pricing page. If paid plans are offered, they're billed in advance, renew until you cancel, and you can cancel at any time; access continues until the end of the paid period. If you go over your storage limit, we may stop accepting new uploads, but we won't delete your existing projects without first giving you notice and a chance to download them.</p>`,
      },
      {
        id: "termination",
        title: "Ending your use",
        icon: "arrow",
        body: html`<p>You can stop using ${o.brand} at any time and ask us to delete your account. We may suspend or close an account that seriously or repeatedly breaks these terms, or if the law requires it, and where reasonable we'll tell you why and let you download your content first. We may change or discontinue features; if we shut the service down we'll give reasonable notice so you can export your work.</p>`,
      },
      {
        id: "liability",
        title: "Disclaimers and liability",
        icon: "info",
        body: html`<p>The service is provided "as is" and "as available". Keep your own copies of important work: we don't promise the service will be uninterrupted or error-free, or that data will never be lost.</p>
<p>To the extent the law allows, we aren't liable for indirect or consequential losses, lost profits or lost data, and our total liability for any claim is limited to the greater of what you paid us in the 12 months before the claim and 50 US dollars. Nothing in these terms limits liability that can't be limited by law, or your rights as a consumer.</p>`,
      },
      {
        id: "law",
        title: "Changes, law and contact",
        icon: "check",
        body: html`<p>We may update these terms; we'll change the date at the top and give signed-in users notice of significant changes before they apply. If you keep using the service after that, the new terms apply. These terms are governed by ${o.law ? html`the laws of ${o.law}` : "the laws of the place where the operator is established"}, without affecting mandatory consumer protections where you live. Questions: ${contact(o)}.</p>`,
      },
    ],
  });
}
