# Privacy Policy

Dayboard replaces the browser new tab page with a board of widgets — clocks,
countdowns, notes, todo lists, quotes, a stopwatch, timers, and habits. This
policy explains what data Dayboard stores and how it is handled.

## Data Dayboard Stores

Dayboard stores only the widgets you create and their content, including:

- Widget titles, colors, and their order on the board
- Clock time zones
- Countdown target dates, times, and recurrence, the names given to the dates on a dates card, and the time zone they were set in
- Note text, todo tasks, curated quote lists, timer durations, stopwatch state, and habit history
- Your optional greeting name and basic item metadata needed to keep the board working

This data is stored using `chrome.storage.sync`, which Chrome syncs across the
browsers where you are signed in. It is never sent anywhere else.

## Data Dayboard Does Not Collect

Dayboard does not collect, transmit, sell, or share user data.

Dayboard does not use:

- Accounts or sign-in
- Analytics
- Advertising
- Tracking
- Remote code

## Permissions

Dayboard requests the `storage` permission so your board remains available when
you open future new tabs, and access to the two hosts above so the stock and
currency cards can read their prices.

## Third Parties

This fork's stock and currency cards request public prices from Yahoo Finance
(`query1.finance.yahoo.com`) and exchange rates from Frankfurter
(`api.frankfurter.dev`). Each request carries only the ticker or the currency pair
and the start date, never your board, your amounts, or any account detail; those
services see the request as they would from any browser. The activity card reads
your public contribution graph from `github.com`, and the activity and GitLab cards
read your own contribution calendar, merge requests and to-dos from the GitLab you
name, using the sessions your browser already has. No token or password is asked
for or stored, and only the names you type (GitHub user, GitLab host and user) are
kept in the board. The speedtest card sends and receives meaningless data to
measure your connection, only when you press its button, and only with the
LibreSpeed server named on it (`speedtest.cesnet.cz` unless you name another).
That server sees your IP address, as any site does; the card asks for no address
lookup and reports no result. The last result stays in this browser and is not
synced. The search box sends what you type to Google when you press Enter. Without such a card on the
board, nothing is requested.

## Data Removal

You can remove individual widgets from Dayboard. You can remove all locally
stored Dayboard data by uninstalling the extension or clearing the extension's
site and storage data in your browser.

## Changes

If this policy changes, the updated version will be published here, and the
file's history in the project's repository shows what changed and when.

## Contact

For questions or support, open an issue at:

https://github.com/danielchalmers/Dayboard/issues
