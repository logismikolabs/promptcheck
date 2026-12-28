# Security Policy

## Supported versions

Only the latest release receives security fixes.

| Version | Supported |
| --- | --- |
| 0.1.0 | Yes |
| < 0.1.0 | No |

## Reporting a vulnerability

Please **do not** open a public issue for security problems. Use
[GitHub private vulnerability reporting](https://github.com/logismikolabs/promptcheck/security/advisories/new),
or email logismikolabs@gmail.com if you cannot use GitHub reporting.
You get an acknowledgement, and fixes are coordinated before any
public disclosure.

## Scope notes

`promptcheck` reads an API key from an environment variable and sends
prompts and eval cases to the OpenAI-compatible endpoint you configure.
It writes cassettes (recorded model outputs and token counts) and reports
to the paths you pass. Reports are welcome for issues such as the API key
leaking into logs, cassettes, or error messages; prompt or case content
being sent to an unexpected host through configuration; and unsafe
handling of crafted provider responses or cassette files.

Out of scope: data handling on the provider side, the content of model
outputs, and the choices recorded in a cassette you commit.
