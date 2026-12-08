# NOTCHAI — NOTCHSHARE & NOTCHMAIL
## Complete End-to-End Production Implementation

Act as a senior full-stack engineer, desktop application architect, cloud infrastructure engineer, and product designer.

I want to introduce two new features inside my existing NotchAI Windows desktop application.

Both features must be completely functional, production-ready, secure, and integrated into the existing application.

Do not build prototypes or mock interfaces. Every button and workflow must work.

# PART 1: NOTCHSHARE — INSTANT SHAREABLE LINKS

## 1. Product Concept

NotchShare allows users to turn almost anything into a shareable link by simply dragging it onto NotchAI.

The idea is simple:

Instead of opening Google Drive, uploading a document, configuring permissions, and copying a link, users should be able to drag a file onto their notch and generate a shareable link within seconds.

Support:
- PDF documents.
- DOCX and DOC files.
- TXT files.
- Images.
- Videos.
- Audio files.
- ZIP archives.
- Spreadsheets.
- Presentations.
- Multiple files.
- Selected or dragged text.

## 2. User Experience

When a user drops a supported file onto the notch, display three primary options:

- Process with AI.
- Convert File.
- Create Shareable Link.

When the user selects Create Shareable Link:

Display a beautiful interface containing:

**File Information**
- File name.
- File type.
- File size.
- File preview where supported.

**Sharing Settings**

Allow users to configure:

1. Anyone with the link can view.
2. Anyone with the link can download.
3. Private link requiring authentication, if supported by the sharing architecture.

Additional settings:
- Link expiration: 1 hour, 24 hours, 7 days, 30 days, or never.
- Optional password protection.
- Optional download limit.
- Allow or disable downloading.
- Custom link name.

Provide a clear indication of the selected permissions.

## 3. Link Generation

When the user clicks Generate Link:

1. Validate the file.
2. Upload it securely to cloud object storage.
3. Store its metadata in the application database.
4. Generate a unique, cryptographically random sharing token.
5. Associate the token with the file and its permissions.
6. Generate a public URL using the NotchAI domain.
7. Display the generated link.

Example:

https://share.notchai.com/s/a8Kx92LmPq

The link should open a beautiful, responsive web page.

Do not expose internal storage paths, S3 object keys, or database IDs in public links.

## 4. Public Sharing Page

Build a separate lightweight sharing page.

When someone opens a link, display:

- NotchAI branding.
- File name.
- File type.
- File size.
- Upload date.
- Preview where supported.
- Download button, if permitted.
- Expiration information.

For images, display an image preview.

For PDFs, display an embedded PDF preview where supported.

For documents, provide an appropriate preview or download option.

For audio and video, provide an appropriate media player.

For unsupported formats, display the file information and download option.

If password protection is enabled, ask the visitor for the password before granting access.

If a link has expired, been revoked, or exceeded its download limit, show a proper error page.

## 5. Text Sharing

Support dragging and dropping selected text.

When text is dropped:

Display:

"Create a shareable link for this text?"

Allow the user to:
- Preview the text.
- Edit the content.
- Set sharing permissions.
- Set expiration.
- Generate a link.

The recipient should be able to view and copy the shared text.

Optionally allow downloading it as a TXT file.

## 6. Share Management

Create a Share History section inside NotchAI.

Users should be able to:

- View previously generated links.
- Copy links.
- Preview shared content.
- See upload dates.
- See expiration dates.
- See download counts.
- Change supported sharing settings.
- Revoke links.
- Delete shared files.
- Extend expiration dates.

Revoking a link must immediately prevent future access.

Deleting a shared file must also schedule its associated storage object for deletion.

## 7. Backend Architecture

Use the existing backend and database architecture.

Important architectural decision:

Do not store large binary files directly inside PostgreSQL or another relational database.

Use:
- Amazon S3 or the existing compatible object-storage infrastructure for actual file contents.
- PostgreSQL for metadata, permissions, ownership, expiration, and sharing records.

Suggested database structure:

### shared_files

- id
- owner_id
- original_filename
- storage_key
- mime_type
- file_size
- checksum
- created_at
- updated_at
- status

### share_links

- id
- shared_file_id
- token_hash
- access_type
- allow_download
- password_hash
- expires_at
- max_downloads
- download_count
- revoked_at
- created_at

Adapt these schemas to the existing database conventions.

## 8. Security Requirements

Implement:

- Cryptographically secure random sharing tokens.
- Store token hashes rather than raw tokens.
- Signed or authenticated download access.
- Short-lived storage URLs.
- File type validation.
- File size restrictions.
- Malware scanning where feasible.
- Rate limiting.
- Password hashing.
- Expiration enforcement.
- Access logging.
- Download limit enforcement.
- Ownership verification.
- Protection against unauthorized file access.
- Protection against enumeration attacks.

Never expose AWS credentials or permanent storage URLs.

Use encryption in transit and at rest.

Ensure that revoking a link immediately blocks new downloads, including access through previously generated application URLs.

For private documents, clearly inform users when the content is being uploaded to cloud storage.

## 9. Storage Lifecycle

Implement automatic cleanup.

When links expire:
- Mark the links as expired.
- Remove public accessibility.
- Schedule the associated files for deletion when no other active shares reference them.

Implement background cleanup jobs.

Do not leave abandoned uploads or temporary files indefinitely.

---

# PART 2: NOTCHMAIL — SEND EMAILS WITHOUT OPENING EMAIL APPS

## 1. Product Concept

NotchMail allows users to send emails and attachments directly from NotchAI.

A user should be able to drag a PDF, image, document, ZIP, or multiple files onto the notch and send them through their Gmail or Outlook account.

No need to open a separate email application.

## 2. First-Time Setup

When a user selects Send Email for the first time:

Display:

"Connect your email account to NotchAI."

Offer:

- Continue with Google.
- Continue with Microsoft.

Use secure OAuth 2.0 authentication.

Support:
- Gmail API.
- Microsoft Graph API for Outlook and Microsoft 365.

Never ask users to enter their Gmail or Outlook passwords directly into NotchAI.

Use the official OAuth authorization pages.

Request only the permissions necessary to send email.

For Gmail, use the appropriate Gmail sending scope.

For Microsoft, use the appropriate delegated Mail.Send permission.

Implement secure callback handling and account disconnection.

Clearly explain the permissions being requested.

## 3. Multiple Email Accounts

Allow users to connect multiple accounts.

Example:

- harsh@gmail.com
- harsh@company.com
- harsh@outlook.com

When sending an email, display:

**Send From**

Allow users to select the account they want to send from.

Show the currently selected account clearly.

Remember the user's preferred default account.

Allow users to disconnect accounts whenever they want.

## 4. Drag-and-Drop Email Workflow

When someone drops a file onto NotchAI, display contextual actions:

- Process with AI.
- Convert File.
- Create Shareable Link.
- Send Email.

When they select Send Email, open a compact email composer.

The composer should contain:

**From**
Connected email account selector.

**To**
Recipient email address.

**CC / BCC**
Optional expandable fields.

**Subject**
Automatically suggest a subject based on the filename.

**Message**
Allow the user to write their own message.

Optionally offer AI-generated email content.

**Attachments**
Display all dropped files with:
- Filename.
- File size.
- File type.
- Remove attachment button.

Allow additional files to be dragged into the composer.

## 5. AI Email Assistant

Introduce an optional AI writing assistant.

Examples:

User drops an invoice.

NotchAI suggests:

Subject: Invoice for Your Review

Message: Hi, please find the attached invoice for your reference. Let me know if you have any questions.

User drops a resume.

NotchAI suggests a professional email for sending an application.

User drops a project report.

NotchAI suggests an appropriate professional message.

Allow users to:
- Generate an email.
- Rewrite professionally.
- Make it shorter.
- Make it friendlier.
- Fix grammar.
- Translate the message.

AI-generated content must remain editable.

Never send automatically without explicit user confirmation.

## 6. Attachment Handling

Implement proper attachment handling.

Before sending:

- Validate all files.
- Check attachment size.
- Validate file types.
- Display total attachment size.
- Warn users about potentially unsafe attachments.

If an attachment exceeds the provider's sending limit:

Offer to generate a NotchShare link instead.

Example:

"The attachments are too large to send directly. Would you like to create a secure NotchShare link and include it in your email?"

If accepted:
1. Upload the file through NotchShare.
2. Generate the sharing link.
3. Insert the link into the email body.
4. Allow the user to review the email.
5. Send after confirmation.

This integration between NotchShare and NotchMail is important.

Do not silently replace attachments with links.

## 7. Sending Process

When the user clicks Send:

1. Validate the recipient address.
2. Validate the selected sender account.
3. Validate the message.
4. Validate attachments.
5. Check OAuth token validity.
6. Refresh tokens when necessary.
7. Construct the email using the appropriate provider API.
8. Send through Gmail API or Microsoft Graph.
9. Handle provider responses.
10. Display the actual sending result.

Show:

- Sending...
- Email Sent Successfully.
- Failed to Send.
- Authentication Expired.
- Attachment Too Large.
- Invalid Recipient.

Prevent accidental duplicate sending.

Do not show success until the provider confirms successful submission.

Clearly distinguish successful submission from confirmed delivery.

## 8. Email History

Create a lightweight Sent Through NotchAI section.

Display:

- Recipient.
- Sender account.
- Subject.
- Sent date.
- Attachment names.
- Sending status.
- Provider message ID where available.

Do not store full email content or attachment contents unnecessarily.

Keep history private to the authenticated user.

---

# PART 3: BACKEND ARCHITECTURE

Keep the two modules independent but interconnected.

Suggested structure:

NotchAI Desktop Application
        |
        v
   NotchDrop UI
        |
        +--------------------+
        |                    |
        v                    v
    NotchShare            NotchMail
        |                    |
        v                    v
  Share API             Email API
        |                    |
        v                    v
  File Storage         OAuth Services
        |                    |
        v                    v
  PostgreSQL          Gmail / Microsoft
        |
        v
  Background Workers

Reuse the existing backend architecture.

Do not create a separate backend unnecessarily.

Suggested backend modules:

- share.controller
- share.service
- share.repository
- share.security
- storage.service
- share.cleanup.worker
- email.controller
- email.service
- gmail.provider
- microsoft.provider
- oauth.service
- email.history.service

Adapt naming and folder structure to the existing repository.

# PART 4: DATABASE & DATA SECURITY

Implement appropriate database migrations.

Add:
- User-owned file records.
- Sharing permissions.
- Sharing tokens.
- OAuth account connections.
- Email sending history.
- File expiration records.
- Audit events.

OAuth refresh tokens must be encrypted at rest using a properly managed encryption key.

Never store provider access tokens in plaintext logs.

Implement tenant and user ownership checks wherever applicable.

Never allow one user to access another user's private files or connected email accounts.

# PART 5: UI/UX REQUIREMENTS

Maintain the existing NotchAI visual identity.

Do not redesign the notch.

The interface should feel like a premium native Windows feature.

Use:
- Smooth expansion animations.
- Clean typography.
- Controlled spacing.
- Elegant transitions.
- Beautiful file previews.
- Compact contextual action cards.
- Clear loading and error states.

NotchShare should feel like generating a link takes only a few seconds.

NotchMail should feel like sending an email is as simple as filling three fields and pressing Send.

Support keyboard navigation and accessibility.

# PART 6: PRODUCTION READINESS

Mandatory requirements:

1. Complete backend and frontend integration.
2. Real Gmail OAuth integration.
3. Real Microsoft OAuth integration.
4. Secure file uploads.
5. Actual shareable public URLs.
6. Functional public sharing pages.
7. Working expiration and revocation.
8. Functional attachment sending.
9. Attachment-size handling.
10. Secure OAuth token refresh.
11. Database migrations.
12. Proper error handling.
13. Rate limiting.
14. Background cleanup.
15. Logging and monitoring.
16. Automated tests.
17. Windows desktop integration testing.

Do not implement fake OAuth connections.

Do not hardcode access tokens.

Do not simulate email sending.

Do not generate fake shareable links.

Do not expose private storage URLs.

If credentials or external configuration are missing, implement the integration and clearly document the required setup rather than pretending the functionality works.

# PART 7: TESTING

Test NotchShare:

- Upload PDF.
- Upload image.
- Upload DOCX.
- Share selected text.
- Generate public link.
- Open link in another browser.
- Download shared file.
- Preview shared file.
- Test password protection.
- Test expiration.
- Revoke link.
- Test download limits.
- Test unauthorized access.
- Test file deletion.

Test NotchMail:

- Connect Gmail.
- Connect Outlook.
- Connect multiple accounts.
- Select sender account.
- Send plain-text email.
- Send HTML email.
- Send one attachment.
- Send multiple attachments.
- Test oversized attachments.
- Generate NotchShare fallback.
- Test expired OAuth credentials.
- Disconnect accounts.
- Verify actual provider responses.
- Prevent duplicate sends.

Test both modules together.

# PART 8: FINAL DELIVERABLE

After development:

1. Provide a complete implementation summary.
2. List new files and modified files.
3. Document all database migrations.
4. Document AWS infrastructure requirements.
5. Document Gmail OAuth configuration.
6. Document Microsoft OAuth configuration.
7. Document required environment variables.
8. Explain how to run the application.
9. Provide actual test results.
10. Identify any remaining limitations.

Do not stop at frontend implementation.

Do not leave placeholder functionality.

Build both modules end to end.

FINAL PRODUCT VISION:

NotchAI should become the fastest way to perform everyday computer tasks.

Drag a file, create a shareable link, send an email, convert a document, or ask AI to understand it.

Everything should happen directly through the notch without forcing users to switch between applications.





