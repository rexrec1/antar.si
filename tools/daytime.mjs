// Every page of a check lives in the early afternoon, whenever the check runs: from 23:00 to 7:00 people and pets sleep
// (src/model/people.ts > BEDTIME) and hardly anyone is on the street. The clock itself stays right, only the browser's time
// zone is another one, so times written here and read there still fit.
const zone = () => {
  const ahead = 14 - new Date().getUTCHours()
  // The names of these zones count the other way: "Etc/GMT-3" is three hours ahead of Greenwich
  return ahead ? `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}` : 'Etc/GMT'
}
export function daytime(browser) {
  const open = browser.newContext.bind(browser)
  browser.newContext = (options) => open({ timezoneId: zone(), ...options })
  return browser
}
