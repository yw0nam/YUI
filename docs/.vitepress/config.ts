import { defineConfig, type DefaultTheme } from 'vitepress'

interface DocLink {
  text: string
  link: string
  items?: DocLink[]
}

interface DocGroup {
  text: string
  items: DocLink[]
}

/** A nav dropdown shows a group's own pages; a page's children stay in the sidebar. */
function navGroups(groups: DocGroup[]): DefaultTheme.NavItemChildren[] {
  return groups.map((group) => ({
    text: group.text,
    items: group.items.map(({ text, link }) => ({ text, link })),
  }))
}

// One list for the sidebar and the top nav, in six reader groups. A page is
// declared here once, and both menus read it from these constants.
const START: DocGroup = {
  text: 'Start',
  items: [
    { text: 'Install', link: '/guide/installation' },
    { text: 'Install with a coding agent', link: '/guide/install' },
    { text: 'How YUI works', link: '/guide/how-it-works' },
    { text: 'Connect a backend', link: '/guide/connect-a-backend' },
    { text: 'Voice in and out', link: '/guide/voice' },
  ],
}

const USE: DocGroup = {
  text: 'Use',
  items: [
    { text: 'What she can do', link: '/guide/capabilities' },
    { text: 'Features', link: '/guide/features' },
    { text: 'Controls', link: '/guide/controls' },
    { text: 'Settings', link: '/guide/settings' },
    { text: 'Cards', link: '/guide/cards' },
    { text: 'Plugins', link: '/guide/plugins' },
    { text: 'Privacy', link: '/guide/privacy' },
  ],
}

const EXTEND: DocGroup = {
  text: 'Extend',
  items: [
    { text: 'Write a plugin', link: '/guide/write-a-plugin' },
    { text: 'Write a backend', link: '/guide/write-a-backend' },
    { text: 'Contribute a plugin', link: '/guide/contribute-a-plugin' },
    { text: 'Add a TTS provider', link: '/guide/add-a-tts-provider' },
    { text: 'Send signals from a producer', link: '/guide/signals-producer' },
    { text: 'Motions', link: '/guide/motions' },
    { text: 'Add a motion', link: '/guide/add-a-motion' },
    {
      text: 'Voice direction',
      link: '/guide/tts-emotion/',
      items: [{ text: 'Irodori', link: '/guide/tts-emotion/irodori' }],
    },
  ],
}

/** The one Releases page, shared by the sidebar group and the top nav. */
const WHATS_NEW: DocLink = { text: "What's new", link: '/guide/whats-new' }

const RELEASES: DocGroup = {
  text: 'Releases',
  items: [WHATS_NEW],
}

const CONFIGURATION: DocGroup = {
  text: 'Configuration',
  items: [{ text: 'Configuration', link: '/reference/configuration' }],
}

const BACKEND_CONTRACT: DocGroup = {
  text: 'Backend contract',
  items: [
    { text: 'Client Context', link: '/reference/client-context' },
    { text: 'Client Tools', link: '/reference/client-tools' },
    { text: 'WebSocket transport', link: '/reference/websocket-transport' },
    { text: 'Signals Ingress', link: '/reference/signals-ingress' },
    { text: 'Threads', link: '/reference/threads' },
    { text: 'Noticing', link: '/reference/noticing' },
  ],
}

const DIAGNOSTICS: DocGroup = {
  text: 'Diagnostics',
  items: [
    { text: 'Logging', link: '/reference/logging' },
    { text: 'Activity Record', link: '/reference/activity-record' },
  ],
}

/** Guide pages meant to be read in order; they get the long-read type. */
const LONG_READ = [
  'guide/installation.md',
  'guide/how-it-works.md',
  'guide/install.md',
  'guide/connect-a-backend.md',
  'guide/voice.md',
  'guide/capabilities.md',
  'guide/cards.md',
  'guide/plugins.md',
  'guide/write-a-plugin.md',
  'guide/write-a-backend.md',
  'guide/contribute-a-plugin.md',
  'guide/signals-producer.md',
  'guide/whats-new.md',
]

const SITE = 'https://yw0nam.github.io/YUI/'

export default defineConfig({
  title: 'YUI',
  description:
    'AI agent companion that turns the agent you already run (OpenClaw, Hermes Agent, or any OpenAI-compatible model) into a VRM waifu on your desktop.',
  base: '/YUI/',
  lang: 'en-US',
  cleanUrls: true,
  appearance: 'force-dark',
  head: [
    ['link', { rel: 'icon', type: 'image/png', href: '/YUI/favicon.png' }],
    [
      'link',
      {
        rel: 'stylesheet',
        href: '/YUI/fonts/pretendardjp/pretendardjp-dynamic-subset.css',
      },
    ],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: 'YUI: AI agent companion' }],
    ['meta', { property: 'og:description', content: 'AI agent companion that turns the agent you already run (OpenClaw, Hermes Agent, or any OpenAI-compatible model) into a VRM waifu on your desktop.' }],
    ['meta', { property: 'og:image', content: 'https://yw0nam.github.io/YUI/og-card.png' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:image', content: 'https://yw0nam.github.io/YUI/og-card.png' }],
  ],
  srcExclude: ['agent-guide/**', 'agents/**', 'landing/**'],
  // The landing page is built by its own Vite config, so it is added by hand.
  sitemap: { hostname: SITE, transformItems: (items) => [{ url: '' }, ...items] },
  transformPageData(pageData) {
    const url = SITE + pageData.relativePath.replace(/(index)?\.md$/, '')
    pageData.frontmatter.head = [
      ['link', { rel: 'canonical', href: url }],
      ['meta', { property: 'og:url', content: url }],
      ...(pageData.description
        ? [
            ['meta', { property: 'og:title', content: `${pageData.title} | YUI` }],
            ['meta', { property: 'og:description', content: pageData.description }],
          ]
        : []),
    ]
    if (LONG_READ.includes(pageData.relativePath)) {
      pageData.frontmatter.pageClass = 'yui-read'
    }
  },
  themeConfig: {
    logoLink: { link: '/YUI/', target: '_self' },
    nav: [
      { text: 'Home', link: '/docs/' },
      { text: 'Guide', items: navGroups([START, USE, EXTEND]) },
      { text: 'Reference', items: navGroups([CONFIGURATION, BACKEND_CONTRACT, DIAGNOSTICS]) },
      { text: WHATS_NEW.text, link: WHATS_NEW.link },
      { text: 'GitHub ↗', link: 'https://github.com/yw0nam/YUI' },
    ],
    sidebar: {
      '/guide/': [START, USE, EXTEND, RELEASES],
      '/reference/': [CONFIGURATION, BACKEND_CONTRACT, DIAGNOSTICS],
    },
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: 'https://github.com/yw0nam/YUI' }],
  },
  markdown: {
    config(md) {
      const fence = md.renderer.rules.fence!
      md.renderer.rules.fence = (tokens, idx, ...rest) =>
        tokens[idx].info.trim() === 'mermaid'
          ? `<Mermaid code="${encodeURIComponent(tokens[idx].content)}" />`
          : fence(tokens, idx, ...rest)
    },
  },
  // Pre-bundled so the dev server does not reload once when a page first imports it.
  vite: { optimizeDeps: { include: ['mermaid'] } },
})
