// Розширення «Надіслати в Бедрок»: пункт у контекстному меню й кнопка на панелі відкривають Бедрок із даними —
// він сам кладе їх у «Вхідні». Нічого нікуди більше не надсилається.
const BEDROCK = 'https://bedrock.mistapologetics.com/'

function send(info, tab) {
  const q = new URLSearchParams({ share: '1' })
  const text = (info && info.selectionText) || ''
  if (text) q.set('text', text)
  q.set('title', (tab && tab.title) || '')
  q.set('url', (info && (info.linkUrl || info.pageUrl)) || (tab && tab.url) || '')
  chrome.tabs.create({ url: BEDROCK + '?' + q.toString() })
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'bedrock', title: 'Надіслати в Бедрок', contexts: ['selection', 'page', 'link'] })
})
chrome.contextMenus.onClicked.addListener(send)
chrome.action.onClicked.addListener((tab) => send(null, tab))
