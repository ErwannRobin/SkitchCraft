# Product Requirements Document & Technical Architecture
## Cross-platform Visual Workspace for macOS and Windows

**Working product name:** TBD  
**Platforms:** macOS and Windows  
**Product type:** Native-feeling desktop image viewer, annotation tool and lightweight editor  
**Document status:** Proposed baseline for implementation  
**Primary objective:** Build an excellent, fast, approachable desktop product for everyday image work. Monetization can follow once the desktop experience is valuable in its own right.

> Engineering decisions taken on top of this baseline live in [decisions.md](decisions.md). The OpenRaster round-trip boundary is specified in [openraster-compatibility.md](openraster-compatibility.md).

---

# 1. Product vision

## 1.1 Vision

A fast visual workspace for opening, understanding, annotating, editing, comparing and sharing images.

The product combines three familiar workflows:

- **View:** Open images and browse folders quickly.
- **Annotate:** Explain something visually with arrows, text, shapes, highlights and redactions.
- **Edit:** Make common image adjustments without opening a heavyweight graphics application.

The experience should feel immediate: open an image, do something useful, and move on.

## 1.2 Product positioning

The application sits between a basic image viewer and a professional image editor.

It is not intended to replace Photoshop, Affinity Photo, Lightroom or a full digital asset management system. Its advantage is the integration of everyday image workflows into one fast, coherent application.

**Product promise:**

> Open any image. Understand it. Mark it up. Make a quick edit. Share it.

## 1.3 Product principles

1. **Speed first:** Opening, navigating and zooming images should feel immediate.
2. **Local-first:** Images remain on the user's computer unless the user explicitly shares them.
3. **No import ceremony:** Opening a folder should not require creating a library or catalog.
4. **Simple by default:** Basic tasks should not require learning a professional editing interface.
5. **Non-destructive where practical:** Preserve the original and allow users to undo or discard edits.
6. **One coherent application:** Viewing, annotation and editing should share the same image workspace.
7. **Standard files:** Do not require a proprietary document format.
8. **Cloud is optional:** The core desktop application should remain useful without an account or subscription.

---

# 2. Target users and use cases

## 2.1 Primary users

- People who frequently inspect images and screenshots.
- Developers and technical support teams explaining bugs or interface behavior.
- Designers and product managers giving visual feedback.
- Office workers annotating documents and screenshots.
- People who want a better everyday image viewer with basic editing capabilities.

## 2.2 Primary workflows

### Workflow A — View

1. Open an image or folder.
2. Display the image immediately.
3. Navigate to the next or previous image.
4. Zoom, pan, rotate or inspect metadata.
5. Compare images if necessary.
6. Copy, export, move or delete the image.

### Workflow B — Capture and annotate

1. Trigger a screenshot shortcut.
2. Capture a screen, window or selected region.
3. Open the capture in the application.
4. Add arrows, text, shapes, highlights or redactions.
5. Copy the result, save it or share it.
6. Optionally receive a shareable URL.

### Workflow C — Light editing

1. Open an image.
2. Crop, rotate, resize or adjust its appearance.
3. Use a brush, eraser, fill or selection.
4. Add or rearrange basic layers.
5. Save a copy in a standard image format or layered format.

### Workflow D — Compare

1. Select two images.
2. Display them side by side.
3. Synchronize zoom and pan.
4. Optionally overlay them or display a difference view.
5. Export or annotate the comparison.

---

# 3. Product scope

## 3.1 Three application modes

### Mode 1 — View

The default mode and the foundation of the application.

| Feature | Priority | Requirements |
|---|---|---|
| Open image | P0 | Open from file picker, drag-and-drop or file association |
| Open folder | P0 | Browse images without importing them |
| Previous/next | P0 | Keyboard navigation through folder images |
| Zoom and pan | P0 | Fit, actual size, zoom in/out and smooth pan |
| Thumbnail strip | P0 | Navigate images in the current folder |
| Full-screen view | P0 | Minimal interface and distraction-free viewing |
| Image metadata | P1 | Dimensions, file size, format and EXIF where available |
| Grid view | P1 | Browse a folder as thumbnails |
| Sorting | P1 | Name, date, size and dimensions |
| Image comparison | P1 | Side-by-side images with synchronized zoom |
| Overlay comparison | P2 | Adjustable opacity and difference display |
| Pixel inspector | P2 | Pixel coordinates and color values |
| Favorites | P2 | Mark frequently used images |
| Contact sheets | P2 | Generate a printable or exportable image overview |

### Mode 2 — Annotate

A dedicated interface inspired by the simplicity of Skitch.

| Feature | Priority | Requirements |
|---|---|---|
| Arrow | P0 | Directional arrows with adjustable color and thickness |
| Rectangle | P0 | Outline and filled rectangle |
| Ellipse | P0 | Outline and filled ellipse |
| Text | P0 | Editable text with font size and color |
| Numbered markers | P0 | Sequential numbered callouts |
| Highlight | P0 | Semi-transparent highlight |
| Blur/redact | P0 | Obscure sensitive regions |
| Freehand pen | P0 | Draw with mouse or stylus |
| Undo/redo | P0 | History for annotation operations |
| Copy result | P0 | Copy flattened result to clipboard |
| Export | P0 | Export annotated image |
| Save editable layers | P1 | Retain annotation appearance in ORA documents |
| Selection/move | P1 | Select, move, resize and delete annotations |
| Keyboard shortcuts | P1 | Fast tool selection and editing |

**Important behavior:** Annotation objects should remain individually editable while the current editing session is open. On export, annotations are rendered into the output image. When saved as ORA, they are preserved as a transparent raster layer; vector-object editability is not guaranteed after closing and reopening.

### Mode 3 — Edit

A lightweight editor, not a mini-Photoshop.

| Feature | Priority | Requirements |
|---|---|---|
| Crop | P0 | Free crop and common aspect ratios |
| Rotate | P0 | 90-degree rotation and arbitrary straighten |
| Flip | P0 | Horizontal and vertical |
| Resize | P0 | Pixel dimensions and proportional scaling |
| Brightness | P0 | Basic adjustment |
| Contrast | P0 | Basic adjustment |
| Saturation | P0 | Basic adjustment |
| Exposure | P1 | Simple exposure adjustment |
| Color temperature | P1 | Warm/cool adjustment |
| Brush | P1 | Basic raster painting |
| Eraser | P1 | Erase on active layer |
| Fill | P1 | Solid-color fill |
| Selection | P1 | Rectangle and ellipse selections |
| Layers | P1 | Create, rename, reorder, hide and delete |
| Layer opacity | P1 | Adjust transparency |
| Merge layers | P1 | Merge selected or visible layers |
| Text layer | P1 | Basic editable text while the document is open |
| Gradients | P2 | Simple linear and radial gradients |
| Blend modes | P2 | Normal, multiply and screen |
| Advanced retouching | Out | No healing, cloning or frequency separation |
| Advanced masks | Out | No complex mask system in initial release |
| Adjustment layers | Out | Adjustments are applied to the working image |
| Vector illustration | Out | No general-purpose vector drawing system |

## 3.2 P0, P1 and P2 definitions

- **P0:** Essential for the first useful public release.
- **P1:** Important, but can follow the initial release.
- **P2:** Valuable enhancements that should not delay the core product.
- **Out:** Explicitly excluded from the initial product direction.

---

# 4. Detailed functional requirements

## 4.1 Application shell

The application should have one main workspace with:

- A top toolbar for mode and document actions.
- A central image canvas.
- A contextual toolbar depending on the selected mode.
- An optional left or bottom thumbnail panel.
- An optional right inspector for metadata, layers or tool properties.
- A status area for zoom, image dimensions and relevant operation feedback.

The interface must adapt to smaller windows and high-DPI displays.

### Navigation

- View, Annotate and Edit are modes within the same workspace.
- Changing mode must not reopen or duplicate the image.
- The current zoom and viewport should be preserved when practical.
- Tool panels should remain predictable and consistent.

## 4.2 File handling

The application must:

- Open files through the operating system's file picker.
- Support drag-and-drop.
- Register appropriate file associations.
- Support opening multiple images and windows.
- Detect external changes to open files.
- Warn before overwriting a file changed by another application.
- Save to a new file by default when the source is not a layered project.
- Preserve orientation and color-profile information where supported.

## 4.3 Screenshot capture

Capture should be available through:

- Full-screen capture.
- Window capture.
- Rectangular region capture.
- Configurable global keyboard shortcuts.
- Clipboard capture or paste where supported.

Capture is a platform integration, not a dependency of the image editing engine.

On macOS, screen capture permissions must be explained clearly. On Windows, capture should use the native Windows capture APIs.

The first release should prioritize reliable capture and opening the result in the workspace. Delayed capture features, scrolling capture and video recording are out of scope. (Scrolling capture has since been added on macOS: see [decisions.md](decisions.md) D24.)

## 4.4 Annotation behavior

Annotations are separate from the source image while editing.

Each annotation must support:

- Selection.
- Movement.
- Resizing where relevant.
- Deletion.
- Color and thickness changes.
- Undo and redo.
- Correct rendering at any zoom level.

Blur and redaction require special care. A redacted export must contain the obscured pixels, not merely a removable overlay that could reveal the original information.

For blur/redact operations, the exported image must be flattened and verified. A solid redaction tool should be available for sensitive information.

## 4.5 Editing behavior

The editor should use a document model with:

- An original or base image.
- A set of editable working layers.
- An annotation layer.
- A sequence of supported image operations.

The editor should not overwrite the original image until the user explicitly chooses to do so.

The initial adjustment tools can operate on the active raster layer. More sophisticated adjustment stacks are deferred.

---

# 5. Supported formats

Format support should be implemented through a controlled decoding and encoding layer rather than scattered across the UI.

## 5.1 Initial format matrix

| Format | Open | Export | Priority |
|---|---:|---:|---|
| JPEG / JPG | Yes | Yes | P0 |
| PNG | Yes | Yes | P0 |
| WebP | Yes | Yes | P0 |
| GIF | Yes, animated | Yes, where practical | P1 |
| HEIC / HEIF | Yes, with the system codec (macOS, Windows with Microsoft's extensions; not Linux) | P1 | P1 |
| TIFF | Yes | Yes | P1 |
| BMP | Yes | Yes | P1 |
| SVG | Yes, rasterized for canvas display | No initial export | P1 |
| AVIF | Yes, if decoder integration is reliable | P1 | P2 |
| PSD | Yes, flattened composite only (8-bit RGB / grey) | No | P2 |
| GIMP XCF | Yes, layers stacked into one picture | No | P2 |
| RAW formats | Yes, with the system codec; else the embedded preview. No development controls | No | P2 |
| PDF | Deferred | No | Out for initial release |
| OpenRaster (.ora) | Yes | Yes | P1 |
| JPEG XL | Yes | No | P2 |
| ICO, TGA, QOI | Yes | No | P2 |
| OpenEXR, Radiance HDR | Yes, clipped to sRGB (no tone mapping) | No | P2 |

### Format policy

- JPEG and WebP exports should expose quality settings.
- PNG should preserve alpha transparency.
- TIFF support should be validated against common variants.
- Animated GIF viewing should be implemented separately from still-image editing.
- Unsupported or partially supported formats must produce clear messages rather than silent corruption.
- HEIC and other platform-dependent formats require licensing and codec validation before finalizing distribution plans.

---

# 6. Non-functional requirements

## 6.1 Performance targets

These are engineering targets to validate on a defined reference machine, not guaranteed specifications.

| Operation | Target |
|---|---|
| Open ordinary JPEG | Under 200 ms where cached and hardware permits |
| Display next cached image | Under 50 ms |
| Pan and zoom | Smooth interaction, targeting 60 fps |
| Open a folder of 1,000 images | Progressive display without blocking the interface |
| Generate thumbnails | Background processing |
| Open a large image | Progressive or tiled rendering where required |
| Switch modes | No unnecessary image reload |
| Save/export | Background processing with visible progress for long operations |

Performance must be measured on both a representative Mac and Windows machine.

## 6.2 Reliability

- The application must not lose unsaved work after a normal recoverable error.
- Long operations must be cancellable where safe.
- Background tasks must not block the UI thread.
- Invalid files must not crash the application.
- Undo history must have memory limits.
- Autosave or recovery snapshots should be used for active editing sessions.

## 6.3 Privacy and security

- Local images remain local by default.
- No automatic upload of images.
- No account required for offline functionality.
- Cloud sharing requires an explicit user action.
- Share links must be unguessable and access-controlled where private.
- Redaction must be applied to exported pixels.
- Telemetry, if introduced, should be opt-in or clearly disclosed and should not include image content.
- Local cache and thumbnail handling must respect file permissions.

## 6.4 Accessibility

- Keyboard navigation for primary workflows.
- Accessible labels for toolbar actions.
- Visible keyboard focus.
- Sufficient contrast.
- Scalable UI.
- Tooltips for unfamiliar icons.
- Support for operating-system accessibility features where feasible.

## 6.5 Platform quality

The product must feel at home on both platforms.

**macOS**
- Native menus and standard keyboard shortcuts.
- Screen Recording permission flow.
- Retina/high-DPI support.
- Clipboard integration.
- Window and file-open behavior consistent with macOS.

**Windows**
- Native file dialogs and clipboard integration.
- Global shortcut registration with conflict handling.
- High-DPI scaling.
- Windows capture permissions and APIs.
- Standard installer and uninstaller.

---

# 7. Technical architecture

## 7.1 Recommended technology stack

| Layer | Technology | Responsibility |
|---|---|---|
| Desktop shell | Tauri 2 | Windowing, application lifecycle and packaging |
| Core language | Rust | File handling, image pipeline, document operations |
| UI | React + TypeScript | Workspace, panels, controls and interactions |
| UI styling | CSS / design tokens | Consistent cross-platform visual system |
| Image decoding | libvips plus selected codec integrations | Fast loading, resizing and thumbnail generation |
| Image rendering | Dedicated GPU-backed renderer | Pan, zoom, compositing and canvas display |
| Image processing | Rust processing layer plus native libraries | Crop, resize, adjustments and raster operations |
| Local database | SQLite | Recent files, preferences, favorites and cache index |
| Local storage | Filesystem | Thumbnails, temporary data and recovery snapshots |
| Cloud backend | Deferred; optional managed backend | Accounts, sharing metadata and subscription state |
| Object storage | Deferred; S3-compatible | User-requested shared image storage |

### Architectural principle

Tauri is the desktop application shell, not the image engine.

The application should not rely on a web canvas as its only image-rendering and editing system. A dedicated image pipeline is necessary for large files, smooth zooming, color handling, compositing and memory management.

## 7.2 High-level architecture

```text
┌───────────────────────────────────────────────┐
│                Desktop Application             │
│                                               │
│  React + TypeScript UI                        │
│  ├── View mode                                │
│  ├── Annotate mode                            │
│  ├── Edit mode                                │
│  ├── Toolbar and inspectors                   │
│  └── Folder and comparison interface          │
│                    │                          │
│              Tauri IPC                         │
│                    │                          │
│  Rust Application Core                        │
│  ├── Document manager                         │
│  ├── File and format manager                  │
│  ├── Image processing engine                  │
│  ├── Annotation engine                        │
│  ├── Layer/compositing engine                 │
│  ├── Thumbnail and cache manager              │
│  ├── Undo/redo and recovery                   │
│  └── Platform adapters                        │
│                    │                          │
│  Native OS APIs / Image Libraries             │
│  ├── macOS capture and clipboard               │
│  ├── Windows capture and clipboard             │
│  ├── Image codecs                              │
│  └── GPU rendering backend                    │
│                                               │
│  Local filesystem + SQLite                    │
└───────────────────────────────────────────────┘
```

## 7.3 Module breakdown

### Module A — Desktop shell

**Responsibilities**
- Application lifecycle.
- Window management.
- File-open events.
- Drag-and-drop.
- Menus and keyboard shortcuts.
- System integration.
- Installer and update mechanism.

**Interface**
- Expose a small set of commands to the UI.
- Avoid putting image-processing logic in the desktop shell.

### Module B — File and format manager

**Responsibilities**
- Detect file formats.
- Decode images.
- Encode exports.
- Read metadata and orientation.
- Manage color profiles.
- Handle unsupported or corrupted files.

**Key design requirement**

Use a common internal image representation so the rest of the application does not need to know whether the source was JPEG, PNG, TIFF or WebP.

### Module C — Image document manager

**Responsibilities**
- Create and close image documents.
- Maintain the source image and working state.
- Track modifications.
- Coordinate layers and annotations.
- Handle save, export and recovery.

This is the central domain module.

### Module D — Image rendering engine

**Responsibilities**
- Display images at different zoom levels.
- Pan smoothly.
- Composite layers.
- Render annotations.
- Handle high-DPI displays.
- Manage large-image memory usage.

**Recommendation**

Use a renderer abstraction so the application can evolve its graphics backend without changing the document model. Evaluate wgpu and platform-native rendering options with an early technical prototype.

For very large images, use tiled or multiresolution rendering instead of repeatedly processing the full-resolution image for every screen update.

### Module E — Annotation engine

**Responsibilities**
- Represent arrows, text, shapes and markers.
- Handle selection and manipulation.
- Render annotations.
- Provide undoable operations.
- Flatten annotations for export.

Annotation geometry should use image coordinates, not screen coordinates. This ensures that annotations remain correctly positioned when the image is zoomed or resized.

### Module F — Editing engine

**Responsibilities**
- Crop and rotate.
- Resize and flip.
- Apply basic adjustments.
- Brush, eraser and fill operations.
- Manage raster layers.
- Merge and composite layers.

Editing operations should be separated from UI controls and represented as commands that can be undone.

### Module G — Viewer and folder manager

**Responsibilities**
- Discover supported images in a folder.
- Sort and navigate files.
- Generate thumbnails.
- Maintain a thumbnail cache.
- Handle file changes and deleted files.
- Provide grid and filmstrip views.

Folder scanning and thumbnail generation must run asynchronously.

### Module H — Comparison engine

**Responsibilities**
- Manage two or more open images.
- Synchronize zoom and pan.
- Align images where possible.
- Render opacity overlays.
- Calculate difference images.

Start with side-by-side and synchronized zoom. Difference views can follow.

### Module I — Screenshot capture

**Responsibilities**
- Capture screen, window or region.
- Trigger global shortcuts.
- Transfer captured images to the document manager.
- Integrate with the clipboard.

Keep platform-specific implementations behind a shared Rust interface.

### Module J — Local data and preferences

**Responsibilities**
- Recent files.
- User preferences.
- Favorites.
- Thumbnail index.
- Recovery state.
- Cache management.

Use SQLite for structured application metadata and the filesystem for actual image data and cache files.

### Module K — Sharing service (later)

**Responsibilities**
- Upload a user-selected image.
- Generate a share link.
- Manage expiry and access settings.
- Track usage and account entitlement.
- Delete hosted content.

The desktop product must not depend on this module to function.

---

# 8. Internal data structures

The internal document model should be independent of the UI framework and image file formats.

The following are conceptual Rust-style structures. They are not intended to be copied directly without implementation review.

## 8.1 Image document

```rust
struct ImageDocument {
    id: DocumentId,
    source: ImageSource,
    width: u32,
    height: u32,
    color_profile: Option<ColorProfile>,
    layers: Vec<Layer>,
    annotations: Vec<Annotation>,
    metadata: ImageMetadata,
    is_modified: bool,
}
```

## 8.2 Image source

```rust
enum ImageSource {
    File {
        path: PathBuf,
        format: ImageFormat,
    },
    Clipboard,
    Capture,
    Generated,
}
```

## 8.3 Layer

```rust
struct Layer {
    id: LayerId,
    name: String,
    visible: bool,
    opacity: f32,
    blend_mode: BlendMode,
    content: LayerContent,
}
```

```rust
enum LayerContent {
    Raster {
        image: RasterBuffer,
        offset_x: i32,
        offset_y: i32,
    },
    Text {
        text: String,
        position: Point,
        style: TextStyle,
    },
}
```

Initial blend modes:

- Normal.
- Multiply.
- Screen.

Text can be represented as a text layer during the current session. When saved to ORA, it may be rasterized into a standard raster layer.

## 8.4 Annotation

```rust
enum Annotation {
    Arrow {
        start: Point,
        end: Point,
        style: StrokeStyle,
    },
    Rectangle {
        bounds: Rect,
        style: ShapeStyle,
    },
    Ellipse {
        bounds: Rect,
        style: ShapeStyle,
    },
    Text {
        position: Point,
        content: String,
        style: TextStyle,
    },
    Marker {
        position: Point,
        number: u32,
        style: MarkerStyle,
    },
    Highlight {
        bounds: Rect,
        color: Color,
        opacity: f32,
    },
    Redaction {
        bounds: Rect,
        method: RedactionMethod,
    },
}
```

```rust
struct Point {
    x: f64,
    y: f64,
}
```

All geometry uses document-space coordinates. The renderer applies the viewport transformation.

## 8.5 Undo and redo

Use a command-based history.

```rust
trait EditCommand {
    fn apply(&mut self, document: &mut ImageDocument);
    fn undo(&mut self, document: &mut ImageDocument);
}
```

Examples:

- AddAnnotation.
- MoveAnnotation.
- DeleteAnnotation.
- CropImage.
- RotateImage.
- AdjustBrightness.
- AddLayer.
- DeleteLayer.
- ChangeLayerOpacity.
- PaintStroke.

The history manager should use memory limits and checkpointing for large raster operations. It should not retain an unlimited number of full-resolution image copies.

## 8.6 Thumbnail cache

```rust
struct ThumbnailRecord {
    file_path: String,
    modified_at: i64,
    file_size: u64,
    width: u32,
    height: u32,
    thumbnail_path: String,
}
```

A cache entry should be invalidated when the source file changes. Use a stable cache key derived from the file identity and modification information, with a stronger content hash when necessary.

---

# 9. File format specification

## 9.1 Design decision

The application will not introduce a proprietary native project format in the initial release.

It will use:

1. Standard image files for ordinary images and exports.
2. OpenRaster (`.ora`) for layered editable documents.
3. Temporary application-managed recovery data for crash recovery.

This keeps the product aligned with the standard-format requirement.

## 9.2 Supported standard formats

### Flat images

- JPEG.
- PNG.
- WebP.
- TIFF, subject to supported variants.
- BMP.
- GIF for viewing.
- HEIC/HEIF where supported.

### Layered documents

- OpenRaster (`.ora`).

OpenRaster is a ZIP-based layered image format with a standard manifest and raster layer assets. It is suitable for basic layer support and avoids requiring users to save everything into a proprietary file.

## 9.3 OpenRaster document structure

An ORA file is a ZIP archive with a structure similar to:

```text
example.ora
├── mimetype
├── stack.xml
├── mergedimage.png
├── thumbnail.png
└── data/
    ├── layer0.png
    ├── layer1.png
    └── layer2.png
```

> Note: the OpenRaster specification places the thumbnail at `Thumbnails/thumbnail.png`; see [openraster-compatibility.md](openraster-compatibility.md).

The application should follow the OpenRaster specification for:

- Canvas dimensions.
- Layer ordering.
- Visibility.
- Opacity.
- Supported blend modes.
- Layer positions.
- Merged preview.
- Thumbnail.

Do not invent an incompatible variation of the format.

## 9.4 Persistence rules

| Content | Saved to flat image | Saved to ORA |
|---|---|---|
| Base image | Flattened | Raster layer |
| Raster layers | Flattened | Separate layers |
| Layer order | Flattened | Preserved |
| Layer visibility | Flattened result | Preserved |
| Layer opacity | Flattened result | Preserved |
| Basic blend modes | Flattened result | Preserved where supported |
| Annotation shapes | Flattened | Transparent raster layer |
| Text annotations | Flattened | Rasterized |
| Metadata | Preserve where possible | Preserve where supported |
| Undo history | No | No |

The user should be warned when saving to a flat format will flatten layers and annotations.

## 9.5 Non-destructive editing policy

For ordinary flat image files:

- Keep the original file untouched by default.
- Apply edits to the in-memory working document.
- Save to a new file or require explicit confirmation before overwriting.
- Preserve undo history during the editing session.
- Use autosave recovery data locally.

A flat image cannot represent an editable layer stack. The application should explain this rather than silently discarding editability.

## 9.6 Recovery data

Recovery snapshots are internal temporary application data, not a user-facing document format.

They should:

- Be stored in an application-managed data directory.
- Be versioned.
- Be cleaned up after a successful save or explicit discard.
- Be used only for crash recovery and unsaved-session restoration.
- Never be presented as a required proprietary format for normal document exchange.

---

# 10. Local storage and database

Use SQLite for lightweight application metadata.

## 10.1 Initial tables

### recent_files

- id
- file_path
- last_opened_at
- file_type
- width
- height

### favorites

- id
- file_path
- created_at

### thumbnails

- id
- file_path
- cache_path
- file_modified_at
- file_size
- width
- height

### preferences

- key
- value
- updated_at

### recovery_sessions

- id
- source_path
- recovery_path
- created_at
- updated_at

The database should not store image binaries. Large image assets belong on the filesystem or in the document itself.

---

# 11. UI and interaction design

## 11.1 Main workspace

Suggested layout:

```text
┌───────────────────────────────────────────────────────┐
│ File   Edit   View   Image   Tools   Window   Help     │
├───────────────────────────────────────────────────────┤
│ View     Annotate     Edit       Compare               │
├──────────────┬─────────────────────────┬──────────────┤
│              │                         │              │
│  Thumbnails  │                         │  Inspector   │
│              │       Image Canvas      │              │
│              │                         │              │
│              │                         │              │
├──────────────┴─────────────────────────┴──────────────┤
│  Zoom 100%      Dimensions       Image information     │
└───────────────────────────────────────────────────────┘
```

This is a structural guide, not a mandatory visual design.

## 11.2 Contextual controls

**View**
- Fit.
- Actual size.
- Zoom.
- Rotate.
- Compare.
- Metadata.

**Annotate**
- Arrow.
- Shape.
- Text.
- Marker.
- Highlight.
- Blur/redact.
- Pen.

**Edit**
- Crop.
- Resize.
- Rotate.
- Adjustments.
- Brush.
- Eraser.
- Fill.
- Layers.

The interface should reveal advanced controls only when relevant.

## 11.3 Essential keyboard shortcuts

| Action | Suggested shortcut |
|---|---|
| Open | Cmd/Ctrl + O |
| Save | Cmd/Ctrl + S |
| Save As | Cmd/Ctrl + Shift + S |
| Export (share) | Cmd/Ctrl + Shift + E |
| Undo | Cmd/Ctrl + Z |
| Redo | Cmd/Ctrl + Shift + Z |
| Copy | Cmd/Ctrl + C |
| Paste | Cmd/Ctrl + V |
| Zoom in | Cmd/Ctrl + Plus |
| Zoom out | Cmd/Ctrl + Minus |
| Fit image | Cmd/Ctrl + 0 |
| Actual size | Cmd/Ctrl + 1 |
| Previous image | Left arrow |
| Next image | Right arrow |
| Full screen | Platform standard |

The capture shortcut should be configurable and should avoid conflicts with system shortcuts.

---

# 12. Cloud and monetization architecture

Cloud functionality is deliberately excluded from the initial core architecture.

> Update: issue #243 replaces this section's sketch where they differ. Stage 1 (public links shared before any sign-in)
> is built: `docs/decisions.md` D20. Stage 2 (accounts by e-mail link, the cloud library, Free and Pro plans, the
> watermark strip, payment with Stripe) is built: D21. The launch (issue #287) is decided in D23: what follows
> describes the product as it ships, and 12.3 and 12.4 below are kept as the first sketch.

## 12.0 SkitchCraft Cloud as it ships (issue #287)

- **The app stays free, local and offline-first.** Nothing is uploaded unless the user chooses Share link. Using the
  app needs no sign-up; a device can share its first links before any sign-in (they belong to the device).
- **SkitchCraft Cloud** turns one picture into a link in one click: a share page with the picture first, its raw file
  one address away (for AI tools and scripts), Markdown on request, link previews in chats. Redactions are burned in
  before the upload; camera and location data never leave the computer.
- **An account** (sign-in by mail link or typed code, no password) gathers the links of every device in the Cloud
  library (app) and the Library (web): folders, tags, views, rename, delete, the editable copy. It can be deleted at
  any time.
- **Plans**, listed by the service (`GET /api/share/config`), never written in the app or the site:
  - **Free**: 250 MB, the SkitchCraft strip under new pictures, links expire after 12 months without a view.
  - **Pro**: €3.99 a month or €39 a year, 50 GB, no strip (also on pictures already shared), links kept while
    subscribed. Cancel at any time; nothing is deleted when leaving.
  - **Studio** (later): €9.99 a month or €99 a year, 500 GB, everything in Pro; shown once its Stripe prices exist.
  - No trial: Free is the trial. Payment by Stripe Checkout in the browser; no purchase inside the Mac App Store build
    (D21), where Pro bought elsewhere works.
- **On the site**: `/cloud` (the product and its rules), `/pricing` (the plans, from the service), `/terms`,
  `/privacy`. The mails of the service are transactional only, in the account's language, with an opt-out for the
  reminders.
- **Not in the launch**: AI features, video, passwords, statistics beyond views, custom addresses, versions, teams.


## 12.1 Product model

- Free desktop application.
- No sign-up needed to use the app; an account only for the cloud library and paid plans.
- Local viewing, annotation and editing remain available offline.
- Optional cloud service for sharing and hosting.
- Subscription monetization only when the cloud service delivers clear recurring value.

## 12.2 Later cloud capabilities

- Upload an annotated image.
- Copy a shareable URL.
- Persistent hosted images.
- Optional private or password-protected links.
- Link expiry.
- Share history.
- Storage quota and usage display.

## 12.3 Suggested initial commercial model

Indicative starting hypothesis, subject to validation:

**Free**
- Desktop application.
- Local image workflows.
- Limited cloud uploads.
- Expiring share links.

**Pro**
- Approximately €3.99/month or €39/year.
- Larger storage allowance.
- Persistent links while subscribed.
- Private/password-protected sharing.
- Share history.

Do not build the business around lifetime hosting promises. Hosting, bandwidth and storage create ongoing costs.

## 12.4 Cloud architecture when introduced

```text
Desktop App
    │
    ├── Authentication
    ├── Upload API
    └── Share-link creation
             │
        Backend API
             │
       Metadata database
             │
      Object storage
             │
       Public share viewer
```

Keep cloud-specific code behind a service interface so it can be introduced without rewriting the local application.

---

# 13. Testing and quality strategy

## 13.1 Unit tests

Test:

- File format detection.
- Image geometry.
- Crop and rotation calculations.
- Annotation geometry.
- Layer ordering.
- Opacity and compositing.
- Undo/redo.
- Metadata extraction.
- Cache invalidation.
- Export behavior.

## 13.2 Integration tests

Test:

- Open, edit and export common formats.
- Open and save ORA documents.
- Open folders with large numbers of images.
- Capture and clipboard workflows.
- Layer compositing.
- Recovery after application interruption.
- External modification of an open file.

## 13.3 Visual regression tests

Maintain sample images covering:

- Transparency.
- Very large dimensions.
- EXIF orientation.
- Embedded color profiles.
- Fine lines and text.
- Gradients.
- Alpha edges.
- Animated GIFs.
- Different aspect ratios.

Compare rendered output against reference images within a defined tolerance.

## 13.4 Cross-platform test matrix

Every release candidate should be tested on:

- A current supported macOS version.
- An earlier supported macOS version.
- Windows 11.
- A range of display scaling factors.
- High-DPI and standard displays.
- Mouse and trackpad interaction.

---

# 14. Phased implementation plan

The recommended strategy is to build a working vertical slice early, rather than implement every subsystem independently.

The estimates below assume one developer working part-time, with experience in desktop software and modern application development. They are planning estimates, not commitments.

## Phase 0 — Technical validation

**Estimated duration: 2–3 weeks**

Objectives:
- Validate Tauri and Rust integration.
- Prototype image decoding and rendering.
- Test a large image.
- Test thumbnail generation.
- Test a minimal GPU canvas.
- Validate file opening on macOS and Windows.
- Test screenshot capture feasibility.

Deliverables:
- Small desktop prototype.
- Image open/display/zoom.
- Initial performance measurements.
- Confirmed library and licensing choices.

**Exit criterion:** The proposed architecture can open and render representative images smoothly on both platforms.

## Phase 1 — Image viewer foundation

**Estimated duration: 5–7 weeks**

Build:
- Main application shell.
- File picker and drag-and-drop.
- Image decoding.
- Folder scanning.
- Thumbnail generation.
- Previous/next navigation.
- Zoom and pan.
- Fit and actual-size modes.
- Basic metadata.
- Recent files.

Deliverable:
- A usable cross-platform image viewer.

**Exit criterion:** A user can open a folder, navigate hundreds of images and inspect them without blocking the interface.

## Phase 2 — Annotation and capture

**Estimated duration: 4–6 weeks**

Build:
- Annotation data model.
- Arrow, rectangle and ellipse.
- Text.
- Numbered markers.
- Pen.
- Highlight.
- Blur and solid redaction.
- Selection and movement.
- Undo/redo.
- Clipboard export.
- Screenshot capture.

Deliverable:
- A useful Skitch-style annotation workflow.

**Exit criterion:** A user can capture or open an image, annotate it and copy or export the result reliably.

## Phase 3 — Lightweight image editor

**Estimated duration: 6–9 weeks**

Build:
- Crop.
- Rotate and flip.
- Resize.
- Brightness, contrast and saturation.
- Basic exposure and temperature if schedule allows.
- Raster brush and eraser.
- Fill.
- Basic selections.
- Layer creation and deletion.
- Layer ordering and visibility.
- Layer opacity.
- Merge and flatten.

Deliverable:
- A coherent basic image editor.

**Exit criterion:** A user can perform everyday edits and export a clean result without needing a separate editor.

## Phase 4 — Standard layered document support

**Estimated duration: 2–4 weeks**

Build:
- OpenRaster import.
- OpenRaster export.
- Layer mapping.
- Blend mode compatibility.
- Preview generation.
- Flattening warnings.
- Recovery snapshots.

Deliverable:
- Basic layered editing with standard document exchange.

**Exit criterion:** Layered documents can be opened, edited, saved and reopened without losing supported layer properties.

## Phase 5 — Comparison and viewer refinement

**Estimated duration: 3–5 weeks**

Build:
- Grid view.
- Improved filmstrip.
- Image comparison.
- Synchronized zoom.
- Overlay comparison.
- Difference view if performance permits.
- Favorites.
- Additional metadata.
- Performance and memory improvements.

Deliverable:
- A differentiated everyday image viewer.

**Exit criterion:** Viewing and comparing images feels like a first-class workflow, not an add-on to the editor.

## Phase 6 — Beta, packaging and polish

**Estimated duration: 4–6 weeks**

Build:
- Installer and packaging.
- File associations.
- Shortcut customization.
- Crash reporting strategy.
- Accessibility improvements.
- Recovery and error handling.
- Documentation.
- Update mechanism.
- Performance profiling.
- Cross-platform release testing.

Deliverable:
- Public beta for macOS and Windows.

**Exit criterion:** Core workflows are stable, understandable and reliable on both platforms.

## Phase 7 — Optional cloud sharing

**Estimated duration: 4–8 weeks, after desktop validation**

Build:
- Authentication.
- Upload API.
- Object storage.
- Shareable links.
- Link permissions and expiry.
- Usage quotas.
- Public share page.
- Subscription and billing integration.

Deliverable:
- Optional cloud sharing service.

**Exit criterion:** Users can share an image without compromising the local-first desktop experience.

## 14.1 Overall schedule

| Milestone | Approximate cumulative time |
|---|---:|
| Technical prototype | 2–3 weeks |
| Viewer foundation | 7–10 weeks |
| Annotation and capture | 11–16 weeks |
| Lightweight editor | 17–25 weeks |
| ORA support | 19–29 weeks |
| Comparison and refinement | 22–34 weeks |
| Public beta | 26–40 weeks |
| Optional cloud service | 30–48 weeks |

A polished public desktop release is therefore a roughly **6–10 month part-time project** under these assumptions. The range could increase significantly if the developer is new to Rust, GPU rendering, image codecs or desktop application development.

---

# 15. Initial release definition

The first public version should not attempt to deliver every feature in the full roadmap.

## Must ship

- macOS and Windows applications.
- Open JPEG, PNG and WebP.
- Open folders and navigate images.
- Fast zoom and pan.
- Thumbnail filmstrip.
- Crop, rotate and resize.
- Basic brightness, contrast and saturation.
- Arrows, shapes, text, markers and redaction.
- Undo and redo.
- Copy and export.
- Basic screenshot capture.
- Basic raster layers.
- OpenRaster import/export.
- Reliable save and recovery behavior.

## Can follow shortly after launch

- Grid browsing.
- Image comparison.
- HEIC and TIFF refinements.
- Favorites.
- Advanced metadata.
- Gradients.
- More blend modes.
- Cloud sharing.

## Explicitly not in the first release

- RAW photo development.
- Full Photoshop-like editing.
- Advanced masks.
- Adjustment layers.
- AI image generation or editing.
- Video recording.
- Full photo library management.
- Collaboration workspaces.
- Mandatory accounts.
- Proprietary project format.

---

# 16. Key technical and product risks

| Risk | Impact | Mitigation |
|---|---|---|
| GPU rendering complexity | High | Prototype early; isolate renderer behind an interface |
| Codec licensing and distribution | High | Audit codecs and licenses before committing to format support |
| Large-image memory usage | High | Use tiled rendering, bounded caches and background processing |
| Cross-platform differences | High | Test macOS and Windows from the first prototype |
| Scope expansion | High | Keep the initial editing scope light |
| ORA compatibility gaps | Medium | Test against other ORA applications and document supported behavior |
| Redaction security | High | Flatten redactions into exported pixels and test recovery paths |
| Slow thumbnail generation | Medium | Progressive generation, caching and background workers |
| Cloud infrastructure costs | Medium | Defer cloud; apply storage and bandwidth limits when introduced |
| UI complexity | Medium | Contextual tools and a small number of modes |

---

# 17. Architecture and implementation decisions to lock

The following decisions form the proposed engineering baseline.

| Decision | Recommendation |
|---|---|
| Desktop shell | Tauri 2 |
| Core language | Rust |
| UI | React + TypeScript |
| Image processing | Dedicated Rust/native image pipeline |
| Rendering | GPU-backed renderer behind an abstraction |
| Metadata database | SQLite |
| Local image storage | Filesystem |
| Default document | Standard image formats |
| Layered document | OpenRaster |
| Annotation persistence | Rasterized transparent layer in ORA |
| Editing model | In-memory document with undo/redo |
| Cloud | Optional later service |
| Account requirement | None for local workflows |
| Initial business model | Free desktop application; optional paid sharing later |

---

# 18. Product success metrics

The first priority is product quality, not immediate monetization.

## Core product metrics

- Time from launch to first displayed image.
- Time to navigate to the next image.
- Time from screenshot capture to completed annotation.
- Percentage of sessions that complete an export or copy action.
- Crash-free sessions.
- Memory usage on large images.
- Number of successful folder-navigation sessions.
- Repeat usage over 7 and 30 days.

## Qualitative validation

Ask beta users:

1. Does it open images faster or more conveniently than their current viewer?
2. Can they understand the annotation tools without instructions?
3. Can they perform common edits without switching applications?
4. Does the application feel coherent rather than like three separate products?
5. Which feature would make them keep it installed?

The most important early signal is whether users choose it as their default image-opening application.

---

# 19. Final product recommendation

Build the product in this order:

1. **Excellent viewer:** Make opening, browsing and inspecting images genuinely fast.
2. **Excellent annotation:** Recreate the immediate usefulness of Skitch.
3. **Light editor:** Add common image operations and basic layers.
4. **Standard layered documents:** Use OpenRaster rather than inventing a proprietary format.
5. **Comparison and refinement:** Make the viewer more useful than a simple file opener.
6. **Cloud sharing:** Add monetization only after the desktop workflow is compelling.

The biggest strategic risk is trying to build a viewer, a screenshot application and an image editor simultaneously. They share an image document model, but their rendering, interaction and performance requirements are substantial.

The strongest approach is to build the viewer first, then add annotation and editing on top of the same core.

**The product should be remembered for being fast and pleasant to use, not for having the longest feature list.**
