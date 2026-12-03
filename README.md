# What it does

This action verifies all links in all Markdown files:

- Are all **external links reachable** (expects 200 as response code)
- Are all **internal link correct** (do files exist)
- Are all **internal anchor links correct** (like "README.md#usage")

A server that answers `429 Too Many Requests` on every attempt doesn't fail the check: the link is reported as a warning, because a rate limit says nothing about whether the link works. The action waits for a `Retry-After` of up to 30 seconds before trying again.

Wikimedia sites (Wikipedia and its sister projects) get a User-Agent that names this action, as [their policy](https://foundation.wikimedia.org/wiki/Policy:User-Agent_policy) asks of bots. They rate-limit requests from data centres, such as GitHub's runners, that claim to be a browser.

# Usage

Just add `- uses: michaelkreil/check-markdown-links@main` as step in your workflow.

## Inputs

- `path`: The directory to scan for Markdown files (default: `.`)
- `skip_hosts`: Newline-separated list of hostnames to skip during external link checking (optional)

# Example

## Basic usage

```yaml
on:
  push:

jobs:
  check-links:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: michaelkreil/check-markdown-links@main
```

## Skip specific hosts

```yaml
on:
  push:

jobs:
  check-links:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: michaelkreil/check-markdown-links@main
        with:
          skip_hosts: |
            example.com
            test.org
            unreliable-api.com
```
