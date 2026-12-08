# NOTCHDROP — COMPLETE FEATURE DEVELOPMENT

You are a senior desktop application engineer, AI architect, Windows systems engineer, and product designer.

Your task is to build **NotchDrop**, a fully functional AI-powered drag-and-drop file assistant inside my existing NotchAI Windows desktop application.

This must be a production-ready implementation, not a prototype, mockup, or frontend-only demonstration.

Every button, interaction, conversion, AI operation, and file-processing workflow must work.

## 1. FIRST: UNDERSTAND THE EXISTING APPLICATION

Before writing any code:

1. Inspect the complete existing repository.
2. Understand the existing desktop architecture, framework, application entry points, components, state management, and backend.
3. Identify how the Notch window is positioned, expanded, collapsed, and managed.
4. Understand the existing AWS Bedrock integration.
5. Identify existing AI conversation, authentication, configuration, and API services.
6. Inspect the current design system, animations, typography, and theme.
7. Identify existing file-handling and system-permission mechanisms.

Do not unnecessarily introduce new frameworks or replace working implementations.

Reuse existing services wherever possible.

Do not break existing features, including:
- AI Chat
- Voice Assistant
- Teleprompter
- Screen Context
- Existing notch animations
- Keyboard shortcuts
- Windows integrations

Prepare a short implementation plan, then implement the complete feature.

Do not stop after presenting the plan.

---

# 2. CORE FEATURE: NOTCHDROP

Introduce a new functionality called NotchDrop.

The notch should become an intelligent file drop zone.

When a user drags a file anywhere over the NotchAI interface:

1. Detect the drag event.
2. Expand the notch smoothly.
3. Display an animated drop-zone interface.
4. Show the detected filename, extension, and file size.
5. Identify the file type.
6. Analyse the available operations.
7. Display contextual actions relevant to that file.
8. Allow the user to select an operation.
9. Execute the operation.
10. Display progress and processing status.
11. Present the result with a preview and download/open options.

The interaction must feel native, premium, and extremely fast.

Support multiple file selection wherever the operation makes sense.

Support common Windows drag-and-drop sources, including File Explorer and desktop files.

Do not interfere with normal drag-and-drop behaviour when NotchDrop is inactive.

## 3. INTELLIGENT FILE DETECTION

Implement a proper file identification system.

Do not rely exclusively on file extensions.

Use MIME detection, file signatures (magic bytes), and format validation where appropriate.

Initially support:

- Images: PNG, JPG, JPEG, WEBP, BMP, TIFF.
- Documents: PDF, DOCX, DOC where supported, TXT, RTF.
- Spreadsheets: XLSX, XLS where supported, CSV.
- Presentations: PPTX, PPT.
- Audio: MP3, WAV, M4A, AAC, OGG, FLAC.
- Video: MP4, MOV, MKV, AVI, WEBM.
- Archives: ZIP.

Detect unsupported, corrupted, encrypted, password-protected, and oversized files gracefully.

Never silently treat an unsupported file as a supported format.

---

# 4. CONTEXTUAL ACTION ENGINE

The interface must dynamically generate available actions based on the detected file type.

Never show every action for every file.

### A. IMAGE ACTIONS

When someone drops an image, display:

1. Enhance Image
2. Compress Image
3. Convert Format
4. Remove Background
5. Extract Text (OCR)
6. Create PDF

#### Enhance Image
- Improve image quality.
- Offer resolution enhancement where supported.
- Preserve the original file.
- Save the enhanced image separately.

#### Compress Image
- Allow quality selection.
- Show original size and estimated output size.
- Support JPG, PNG and WEBP where applicable.
- Let users download the compressed file.

#### Convert Image
Support:
- PNG to JPG.
- JPG to PNG.
- PNG/JPG to WEBP.
- WEBP to PNG/JPG.
- BMP to PNG/JPG.
- TIFF to PNG/JPG.

Validate conversions and preserve image orientation and transparency when supported.

#### Remove Background
Integrate a reliable background-removal implementation.

Display the original and processed image.

Allow transparent PNG output.

Do not simulate background removal with CSS or a visual placeholder.

#### OCR
Extract text from images and allow users to copy or save the result.

---

### B. PDF ACTIONS

When someone drops a PDF, display:

1. Summarise PDF
2. Extract Text
3. Translate PDF
4. Convert PDF
5. Extract Tables
6. Ask AI About This PDF
7. Extract Images
8. Compress PDF

#### Summarise PDF

Use AI to generate:
- Short summary.
- Detailed summary.
- Key points.
- Important names and dates.
- Action items.
- Executive summary.

For long documents, implement page-based extraction and chunking.

Do not send an entire large PDF blindly to an LLM.

#### Extract Text

Extract text while preserving logical reading order where possible.

Support scanned PDFs using OCR.

#### Translate PDF

Allow the user to select a target language.

Preserve document structure and formatting as closely as possible.

Generate a translated downloadable PDF.

#### Convert PDF

Support:
- PDF to DOCX.
- PDF to TXT.
- PDF pages to PNG/JPG.
- Images to PDF.

For scanned documents, use OCR when required.

For PDF-to-DOCX, preserve headings, paragraphs, tables, and images as closely as the conversion technology permits.

#### Extract Tables

Identify tables and export them to XLSX or CSV.

Validate extracted rows and columns.

#### Ask AI About This PDF

Create a document-specific chat interface.

Users should be able to ask:
- What is this document about?
- Find all important dates.
- Explain page 5.
- Extract all financial figures.
- What are the main conclusions?

Use document-aware retrieval and page references.

AI responses must distinguish extracted facts from assumptions.

---

### C. AUDIO ACTIONS

When someone drops an audio file, display:

1. Transcribe Audio
2. Summarise Audio
3. Extract Key Points
4. Translate Transcript
5. Convert Audio Format

#### Transcription

Generate accurate transcripts using an appropriate speech-to-text engine.

Support timestamps where possible.

Identify different speakers when the transcription engine supports diarization.

Allow users to export transcripts as TXT, DOCX, or SRT where applicable.

#### Summarisation

Generate:
- Short summary.
- Detailed summary.
- Important discussion points.
- Action items.
- Important timestamps.

#### Audio Conversion

Support common conversions such as:
- MP3 to WAV.
- WAV to MP3.
- M4A to MP3.
- FLAC to WAV.
- WAV to FLAC.

Validate generated audio files.

---

### D. VIDEO ACTIONS

When someone drops a video, display:

1. Extract Audio
2. Generate Subtitles
3. Transcribe Video
4. Summarise Video
5. Extract Frames
6. Convert Video

#### Extract Audio

Extract audio using FFmpeg.

Allow MP3 and WAV output.

#### Generate Subtitles

Transcribe the video and generate downloadable SRT subtitles.

Preserve timestamps.

#### Summarise Video

Extract audio, transcribe it, and use AI to generate a summary.

Optionally sample video frames to understand visual context.

Combine visual and audio context where appropriate.

#### Extract Frames

Allow users to extract:
- Thumbnail.
- Selected timestamps.
- Frames at configurable intervals.

#### Convert Video

Support selected common conversions using FFmpeg.

Display progress and allow cancellation.

---

### E. ZIP ACTIONS

When someone drops a ZIP archive, display:

1. Extract ZIP
2. Inspect Contents
3. Summarise Contents
4. Search Files

#### Extract ZIP

Allow extraction into a selected destination.

Protect against:
- ZIP path traversal.
- Malicious archive entries.
- Unexpected nested archives.
- Excessive decompressed file sizes.
- Archive bombs.

#### Inspect Contents

Show:
- Filename.
- File type.
- File size.
- Folder structure.
- Total files.
- Total archive size.

#### Summarise Contents

Read supported documents inside the archive and generate an overview.

Never execute files inside archives.

---

# 5. SMART OCR — DEDICATED FUNCTIONALITY

Build OCR as a reusable service.

It should work independently and also be accessible through contextual file actions.

Requirements:

- Extract text from images.
- Extract text from scanned PDFs.
- Support multiple pages.
- Preserve paragraphs and reading order where possible.
- Detect common document layouts.
- Support multiple languages through configurable OCR engines.
- Handle rotated and low-quality images.
- Provide copy, edit, and export functionality.

Use a suitable OCR engine such as PaddleOCR, Tesseract, or another reliable implementation.

Choose based on compatibility, accuracy, deployment size, and performance.

For PDFs, determine whether pages already contain selectable text before running OCR.

Avoid unnecessary OCR on digitally generated PDFs.

Display the extracted text in an editable interface.

---

# 6. AI DOCUMENT ASSISTANT

Build a dedicated document intelligence interface.

Whenever a user uploads or drops a supported document, they should be able to interact with it conversationally.

Features:

- Summarise lengthy documents.
- Extract important information.
- Generate executive summaries.
- Translate documents.
- Extract tables.
- Rewrite content professionally.
- Ask questions about the document.
- Find specific information.
- Compare information across supported documents.

### AWS Bedrock Integration

Reuse the existing AWS Bedrock integration.

Use an appropriate model for each operation.

Use multimodal models for image understanding where needed.

Use text models for summarisation, rewriting, extraction, and document Q&A.

Implement:
- Token-aware chunking.
- Context management.
- Document retrieval.
- Relevant page references.
- Retry mechanisms.
- Request timeouts.
- Error handling.
- Usage and cost tracking.

Do not send unnecessarily large documents to Bedrock.

For long documents, use a retrieval-based architecture.

Do not expose AWS credentials in the frontend.

All Bedrock requests must pass through the existing secure backend architecture.

---

# 7. PREMIUM USER INTERFACE

The UI must follow the existing NotchAI design system.

Do not redesign the application.

NotchDrop should feel like a native extension of the existing notch.

### Initial Drop State

When the user drags a file onto the notch:

Display:
- Animated drop-zone border.
- Subtle glow.
- "Drop to get started" text.
- Supported file type indicator.

### File Detection State

After dropping:

Display:
- File icon or thumbnail.
- Filename.
- File size.
- Detected format.
- Suggested actions.

### Action Selection State

Display contextual actions as beautiful interactive cards.

Each action should have:
- Clear icon.
- Short description.
- Processing estimate where available.
- Smooth hover animation.

### Processing State

Show:
- Current operation.
- Animated progress indicator.
- Processing percentage when measurable.
- Cancel button.
- Status messages.

Never display fake progress percentages.

### Completion State

Show:
- Success animation.
- Output filename.
- Output file size.
- Preview where appropriate.
- Open File.
- Show in Folder.
- Save As.
- Try Another Action.

Allow users to return to the previous screen.

Implement proper empty, loading, error, and success states.

---

# 8. TECHNICAL ARCHITECTURE

Build this as a modular system.

Suggested architecture:

NotchDrop UI
    |
    v
File Drop Handler
    |
    v
File Identification Service
    |
    v
Contextual Action Engine
    |
    v
Operation Dispatcher
    |
    +---------------------+
    |          |          |
    v          v          v
Image       Document    Media
Processor   Processor   Processor
    |          |          |
    +----------+----------+
               |
               v
        AI Intelligence
               |
               v
         AWS Bedrock
               |
               v
        Output Manager
               |
               v
       User Downloads

Use the appropriate implementation for the existing architecture.

Separate the following responsibilities:

- File detection.
- File validation.
- OCR.
- Image processing.
- Document processing.
- Audio processing.
- Video processing.
- Archive processing.
- AI orchestration.
- Output management.
- Progress tracking.

Do not put all file-processing logic into one component or one oversized backend controller.

Use background workers for CPU-intensive and long-running operations.

Keep the notch responsive during processing.

---

# 9. PRODUCTION-READY REQUIREMENTS

These requirements are mandatory.

### Security

- Validate files before processing.
- Never execute uploaded or dropped files.
- Prevent path traversal.
- Prevent ZIP bombs.
- Use safe temporary directories.
- Apply file-size and processing-time limits.
- Avoid arbitrary shell command execution.
- Sanitize filenames.
- Prevent temporary-file leakage.
- Never expose API keys or AWS credentials.
- Require explicit user consent before uploading private documents to cloud AI services.
- Never silently transmit document contents.

### Performance

- Keep UI operations non-blocking.
- Use background workers.
- Support cancellation.
- Clean up temporary files.
- Avoid unnecessary memory consumption.
- Handle large documents using streaming or page-based processing.
- Cache reusable processing results where appropriate.

### Reliability

- Implement proper error handling.
- Add retries for transient API failures.
- Handle interrupted processing.
- Validate output files.
- Prevent duplicate operations.
- Provide meaningful error messages.
- Never report success if output generation failed.

### Privacy

- Keep local processing local wherever possible.
- Clearly indicate when cloud processing is required.
- Ask for permission before sending files to AWS Bedrock or external services.
- Allow users to delete temporary processing data.
- Do not retain original files unnecessarily.

---

# 10. TESTING

Do not consider the feature complete until it has been tested.

Create automated tests for:

- File type identification.
- Invalid file detection.
- File-size restrictions.
- OCR extraction.
- PDF text extraction.
- PDF summarisation.
- Document Q&A.
- Image conversion.
- Image compression.
- Background removal.
- Audio transcription.
- Audio conversion.
- Video audio extraction.
- Subtitle generation.
- ZIP extraction.
- ZIP security.
- Cancellation.
- Temporary-file cleanup.
- Error handling.

Test actual input files and validate actual generated outputs.

Include integration tests for AWS Bedrock using mocked services where appropriate, plus real integration verification in the configured development environment.

Test the complete drag-and-drop flow on Windows.

Verify that:
- The notch expands correctly.
- Files are detected correctly.
- Contextual actions are accurate.
- Operations execute successfully.
- Output files open correctly.
- Existing NotchAI features remain functional.

---

# 11. IMPLEMENTATION RULES

1. Do not build fake functionality.
2. Do not use placeholder buttons.
3. Do not hardcode AI responses.
4. Do not simulate file conversion.
5. Do not use frontend-only processing for operations requiring actual file manipulation.
6. Do not introduce unnecessary dependencies.
7. Reuse existing AWS and application infrastructure.
8. Keep code modular and maintainable.
9. Document new dependencies and installation requirements.
10. Handle Windows-specific packaging and runtime requirements.
11. Ensure the application can be built and launched successfully.
12. Preserve the existing application experience.

If an external API, model, or service requires credentials, implement the complete integration and clearly identify the required configuration. Never pretend it works without credentials.

---

# 12. FINAL DELIVERABLE

Once implementation is complete:

1. Provide a summary of everything implemented.
2. List all new files and modified files.
3. Document dependencies and installation requirements.
4. Document environment variables and configuration.
5. Explain how each processing engine works.
6. Provide instructions for testing every action.
7. Identify any features that require external API credentials.
8. Report actual test results.
9. List any known limitations.

The final result must be a working, production-oriented NotchDrop module integrated into the existing NotchAI desktop application.

**PRODUCT PHILOSOPHY:**

NotchAI should make everyday computer tasks dramatically easier.

A user should not need to open five different applications to perform five simple operations.

They should simply drag a file onto their notch, choose an action, and let NotchAI handle the rest.

Make it feel effortless.