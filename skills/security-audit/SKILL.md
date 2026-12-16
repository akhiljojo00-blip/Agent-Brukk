---
name: security-audit
description: Audits code for hardcoded secrets, injection risks, path traversal, broken auth, and unsafe defaults.
---

# Security Audit Skill

Use this skill when reviewing code, PRs, endpoints, or configuration for security vulnerabilities.

## Audit Checklist
1. **Secrets & Credentials**:
   - Search for hardcoded API keys, tokens, passwords, private keys, or `.env` files committed or logged.
   - Verify error handlers and logs redact `Bearer` tokens and credentials.
2. **Path Traversal & File Access**:
   - Confirm every file read/write resolves paths against an explicit root and rejects `..`, absolute escapes, and symbolic links.
   - Ensure sensitive files (`.env*`, `*.pem`, `*.key`, `.git/`) are blocked.
3. **Injection & Command Execution**:
   - Check SQL queries for parameterization, shell commands for unsanitized user input, and HTML/markdown rendering for XSS.
   - Verify `run_command` / `spawn` calls strip sensitive host environment variables and enforce timeouts and output caps.
4. **Authentication, Authorization & Network Exposure**:
   - Check CORS origins, HTTP methods, bind host (`127.0.0.1` vs `0.0.0.0` for local tools), and schema validation (Zod/type checks) on every endpoint.
   - Look for fail-open defaults (e.g., fallback secrets, `verify: false`, permissive wildcard rules).

## Reporting Format
Group findings by severity (**Critical**, **High**, **Medium**, **Low**) with exact `file:line`, impact, and concrete remediation.
