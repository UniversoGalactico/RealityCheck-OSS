# Safety and private reports

RealityCheck exercises trusted, disposable **local static web builds** with synthetic input. It is not a security scanner or a sandbox for unknown JavaScript. Do not run a stranger's build in a browser profile containing real accounts. Do not point it at public services or use personal data in a demo.

## Before sharing evidence

`share.html` is offline, not anonymous. It may contain the full screen, visible text and embedded image bytes even when a section is collapsed. Receipts, exported tests and traces may carry typed values, IDs and local paths. Share a small synthetic reproduction and inspect **all** embedded data first. Never upload credentials, captured real profiles or unredacted customer screenshots.

## Reporting a sensitive problem

Do not post sensitive details, logs or a working exploit in an issue or pull request. If this repository's **Security** tab offers **Report a vulnerability**, use that private channel. If it does not, file only a neutral request for a private contact (no technical details or attachments), or contact a maintainer through a private channel you already know. No particular response time is promised.

For ordinary local QA bugs and false positives, the issue templates are appropriate. Include the version, measured expectation and one harmless reproducible example.
