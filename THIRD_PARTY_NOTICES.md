# Attribution

This project is independent and is not affiliated with or endorsed by OpenAI.
Codex, ChatGPT and OpenAI remain their owners' trademarks.

## Architecture references

- [ugarchance/codex-plus-plus](https://github.com/ugarchance/codex-plus-plus):
  external ChatGPT authentication, isolated app copies, and fixed-length Windows
  executable integrity metadata updates. The integrity adapter follows that
  project's narrowly scoped implementation approach. MIT notice below.
- [Rice-dog/code-codex](https://github.com/Rice-dog/code-codex):
  registered-alias activation, launch-owned native transport, correlated account
  handoff, identity confirmation and preserving ordinary native transport.
  Referenced for design; no executable or source from it is bundled.
- [OpenAI Codex](https://github.com/openai/codex): official app-server protocol.

## Codex++ MIT notice

MIT License

Copyright (c) 2026 the Codex++ authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Dependencies

The lockfile pins all build dependencies. Their license notices remain in their
packages. Build dependencies are not shipped inside the installed runtime.
The 0.5 runtime installer embeds the locally supplied Node.js executable and
this project's dependency-free runtime. Historical installers also included
build dependencies with their complete license files.
Node.js's version-matched license is included under `runtime/LICENSE`.
No official application binary, archive, model, credential or conversation is
included in the source release. The installer uses the user's installed Codex.
