import { normalizeUi, uiSummary, ROUTE_MODES, UI_BLOCK_TYPES, UI_ICONS } from '@shared/workerUi'
import { registerToolSource, type AgentTool } from './tools'

/**
 * show_ui: a card the agent lays out itself from blocks (shared/workerUi.ts),
 * in a worker's thread or in Chat: a figure and its trend, a flight, a
 * build's status, a comparison, a plan with tabs. Drawn by Eaon in its own
 * style; nothing the agent writes runs. A card with an id is one the agent
 * keeps: showing it again by that id changes it where it first appeared.
 */
export const uiTool: AgentTool = {
  name: 'show_ui',
  description: `Show the user a card you design, when an answer reads better as a small app than as text: a figure and its trend, a status, a flight, choices, results. Eaon draws it; nothing you write runs. Say the takeaway in a line too. Never put a number on a card that no tool, file or the user gave you.
id ("ci-main"): show that id again to update the card in place (send all of it); a changed value shows the old one struck through.
Header: title, subtitle, icon (${UI_ICONS.join('|')}), app (a plugin, "github": its logo), status ("Live" or {label, tone}).
Blocks {type, …}:
metric {label, value, change: "+4%"} · stats {items} (2-4 figures) · fields {items, columns} — an item is "Label: value" or {label, value, change|was, tone}
chart {style: line|area|bar, unit, series:[{name, points:[[x, y], …]}]}, or views:[{label, series}] to switch between
stock {symbol, range: 1d|5d|1mo|6mo|1y, news: true} — live; Eaon fetches it
route {from:{code, name, time}, to, mode: ${ROUTE_MODES.join('|')}}
tabs {tabs:[{label, blocks}], at: "bottom"} · table {columns, rows} · list {items:[{title, detail, value}]} · progress {label, value, max} · badges {items} · heading {text} · text {text} · divider {style: "ticket"}
actions, on the card or in a buttons block: {label, reply} sends you the reply as the user's answer; {label, url} opens a link; {connect: "github"} asks the user for a plugin you need: they connect it or let you use it, and you get a message when it's done.
tone: up|down|neutral|good|warn|bad|info`,
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'string' },
      title: { type: 'string' },
      subtitle: { type: 'string' },
      icon: { type: 'string' },
      app: { type: 'string' },
      status: { type: 'object', properties: { label: { type: 'string' }, tone: { type: 'string' } }, required: ['label'] },
      blocks: { type: 'array', items: { type: 'object', properties: { type: { type: 'string', enum: UI_BLOCK_TYPES } }, required: ['type'], additionalProperties: true } },
      actions: {
        type: 'array',
        items: { type: 'object', properties: { label: { type: 'string' }, reply: { type: 'string' }, url: { type: 'string' }, connect: { type: 'string' } } }
      }
    }
  },
  mutating: false,
  describe: (input) => (typeof input.title === 'string' && input.title.trim()) || 'A card',
  run: async (input) => {
    const result = normalizeUi(input)
    if ('error' in result) return { text: result.error, isError: true }
    const skipped = result.skipped.length ? ` Left out, fix and show it again if they matter: ${result.skipped.join('; ')}.` : ''
    const kept = result.ui.id ? ` It is card "${result.ui.id}": show_ui with that id again changes it.` : ''
    const asked = [...(result.ui.actions ?? []), ...result.ui.blocks.flatMap((b) => (b.type === 'buttons' ? b.actions : []))].flatMap((a) => (a.connect ? [a.label.replace(/^Connect /, '')] : []))
    const waiting = asked.length ? ` You asked for ${asked.join(' and ')}: you get a message once the user has given it. Until then do other work or end your turn.` : ''
    return `Shown to the user: ${uiSummary(result.ui)}, ${result.ui.blocks.length} block${result.ui.blocks.length === 1 ? '' : 's'}.${kept}${waiting}${skipped}`
  }
}

// Chat (and its IDE) on Eaon's own loop. A worker gets the same tool with its own apps (features/workers/apps.ts).
const inChat = (query: { mode: string; depth: number; request: { workerId?: string } }): boolean => query.mode === 'work' && query.depth === 0 && !query.request.workerId

registerToolSource({
  id: 'cards',
  tools: (query) => (inChat(query) ? [uiTool] : []),
  guidance: (query) =>
    inChat(query)
      ? 'When an answer has figures, a status or choices (test or benchmark results, a build or deploy, usage, a comparison, a plan), you can show it as a card with show_ui and say the takeaway in a line. Give a card that will change an id and update it with show_ui as things move rather than repeating it. Don’t use cards for code, diffs or plain explanations. If you need a plugin you have no tools for (GitHub, Gmail…), show_ui a card with app and actions [{connect}] rather than only saying so.'
      : null
})
