# animus-subject-wikimedia-recentchanges

Wikimedia MediaWiki recent changes subject backend for Animus.

## Install

```bash
animus plugin install launchapp-dev/animus-subject-wikimedia-recentchanges --require-signature
```

## Configuration

Optional environment:

- `WIKIMEDIA_API_URL` defaults to `https://www.mediawiki.org/w/api.php`.
- `WIKIMEDIA_WEB_URL` defaults to `https://www.mediawiki.org/wiki`.
- `WIKIMEDIA_RC_TYPES` filters recent change types such as `edit|new|log`.
- `WIKIMEDIA_NAMESPACE` filters by namespace id such as `0`, `1`, or `12`.
- `WIKIMEDIA_RC_SHOW` passes an rcshow filter such as `!bot`, `bot`, `anon`, or `!minor`.
- `WIKIMEDIA_RC_TAG` filters by tag.
- `WIKIMEDIA_RC_USER` filters by exact username.
- `WIKIMEDIA_RC_FROM` passes `rcstart`.
- `WIKIMEDIA_RC_TO` passes `rcend`.
- `WIKIMEDIA_RC_DIR` is `older` or `newer`. Defaults to `older`.
- `WIKIMEDIA_QUERY` applies a local text query to change metadata.
- `WIKIMEDIA_LIMIT` caps each API page between 1 and 500 changes. Defaults to `50`.

## Subject Kind

This plugin serves `wikimedia.recentchange` subjects. Subject ids are shaped as:

```text
wikimedia.recentchange:789:<encoded-change-payload>
```

The plugin maps public MediaWiki `recentchanges` rows to Animus subjects. Type,
namespace, title, page and revision ids, rcid, user, timestamp, comment, size
delta, log metadata, tags, flags, and raw change metadata are preserved in
`custom`.

## Source

The default source is the public MediaWiki Action API recent changes module:

- `https://www.mediawiki.org/wiki/API:RecentChanges`

The default endpoint is MediaWiki.org, but any compatible MediaWiki API can be
used by setting `WIKIMEDIA_API_URL` and `WIKIMEDIA_WEB_URL`.
