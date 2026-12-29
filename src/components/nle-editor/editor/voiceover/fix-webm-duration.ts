/**
 * Patches the Duration field in a MediaRecorder webm blob's EBML SegmentInfo
 * element. MediaRecorder doesn't write the duration into the container header
 * (Chrome bug 642012), which leaves the EBML Duration unset and causes
 * server-side ffprobe to return `N/A`.
 *
 * This walks the EBML structure (Segment → Info), inserts or replaces the
 * Duration element with a Float64 value, and re-serializes the file with the
 * Info element's size VINT updated.
 *
 * The Segment element in MediaRecorder output uses the "unknown size" marker
 * (all 1 bits in the size VINT), so it doesn't need to be updated.
 *
 * Reference: https://www.matroska.org/technical/elements.html
 */

// EBML element IDs (encoded form, big-endian)
const SEGMENT_ID_BYTES = [0x18, 0x53, 0x80, 0x67];
const INFO_ID_BYTES = [0x15, 0x49, 0xa9, 0x66];
const DURATION_ID_BYTES = [0x44, 0x89];

const TIMECODE_SCALE_DEFAULT_NS = 1_000_000; // 1 ms — MediaRecorder default

interface ParsedElement {
  id: number; // numeric ID for comparison
  idStart: number; // offset of the first ID byte
  idLength: number; // length of the ID VINT (1–4)
  sizeStart: number; // offset of the first size byte
  sizeLength: number; // length of the size VINT (1–8)
  contentSize: number; // declared content size, or -1 if "unknown size"
  contentStart: number; // offset of the first content byte
  contentEnd: number; // offset just past the content (or buffer end if unknown)
}

/** EBML variable-length integer: leading 1-bit indicates total length. */
const readVintLength = (firstByte: number): number => {
  for (let i = 0; i < 8; i++) {
    if (firstByte & (0x80 >> i)) return i + 1;
  }
  return 8;
};

/** Read an EBML element header at `offset` and return its layout. */
const readElement = (
  bytes: Uint8Array,
  offset: number,
  bufferEnd: number,
): ParsedElement | null => {
  if (offset >= bufferEnd) return null;

  // ID — VINT, but the leading length bits are kept (used as part of the ID)
  const idLength = readVintLength(bytes[offset]);
  if (offset + idLength > bufferEnd) return null;
  let id = 0;
  for (let i = 0; i < idLength; i++) {
    id = id * 256 + bytes[offset + i];
  }

  // Size — VINT, but the leading length bits are stripped to get the value
  const sizeStart = offset + idLength;
  if (sizeStart >= bufferEnd) return null;
  const sizeFirst = bytes[sizeStart];
  const sizeLength = readVintLength(sizeFirst);
  if (sizeStart + sizeLength > bufferEnd) return null;

  const valueMask = 0xff >> sizeLength;
  let contentSize = sizeFirst & valueMask;
  let allOnes = (sizeFirst & valueMask) === valueMask;
  for (let i = 1; i < sizeLength; i++) {
    const b = bytes[sizeStart + i];
    contentSize = contentSize * 256 + b;
    if (b !== 0xff) allOnes = false;
  }
  const isUnknownSize = allOnes;

  const contentStart = sizeStart + sizeLength;
  const contentEnd = isUnknownSize ? bufferEnd : contentStart + contentSize;

  return {
    id,
    idStart: offset,
    idLength,
    sizeStart,
    sizeLength,
    contentSize: isUnknownSize ? -1 : contentSize,
    contentStart,
    contentEnd,
  };
};

/** Encode a non-negative integer as the smallest valid EBML VINT. */
const writeVint = (value: number): Uint8Array => {
  // Find the smallest length where `value` fits without colliding with the
  // "unknown size" sentinel (all-ones).
  let length = 1;
  while (length <= 8) {
    // Maximum representable value at this length is (2^(7*length)) - 2.
    // Using -2 to leave room for the all-ones sentinel.
    const max = Math.pow(2, 7 * length) - 2;
    if (value <= max) break;
    length++;
  }
  if (length > 8) {
    throw new Error(`VINT value too large: ${value}`);
  }
  const bytes = new Uint8Array(length);
  // Write value bytes, big-endian.
  let v = value;
  for (let i = length - 1; i >= 0; i--) {
    bytes[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  // Set the leading length marker bit on the first byte.
  bytes[0] |= 0x80 >> (length - 1);
  return bytes;
};

/** Build a Duration element: ID (0x4489) + size (8) + Float64 value. */
const buildDurationElement = (durationMs: number): Uint8Array => {
  const out = new Uint8Array(2 + 1 + 8);
  out[0] = DURATION_ID_BYTES[0];
  out[1] = DURATION_ID_BYTES[1];
  // Float64 always uses 8 bytes; size VINT 0x88 = length 1, value 8.
  out[2] = 0x88;
  const view = new DataView(out.buffer, out.byteOffset + 3, 8);
  view.setFloat64(0, durationMs, false); // big-endian
  return out;
};

const idEquals = (id: number, expected: readonly number[]): boolean => {
  let v = 0;
  for (const b of expected) v = v * 256 + b;
  return id === v;
};

/** Walk the children of `parent` and return the first one matching `id`. */
const findChild = (
  bytes: Uint8Array,
  parent: ParsedElement,
  expectedIdBytes: readonly number[],
): ParsedElement | null => {
  let cursor = parent.contentStart;
  while (cursor < parent.contentEnd) {
    const child = readElement(bytes, cursor, parent.contentEnd);
    if (!child) return null;
    if (idEquals(child.id, expectedIdBytes)) return child;
    if (child.contentEnd <= cursor) {
      // Pathological — avoid infinite loop on malformed input.
      return null;
    }
    cursor = child.contentEnd;
  }
  return null;
};

/**
 * Patch the Duration in a webm/Matroska blob produced by MediaRecorder.
 *
 * @param blob          The original recording blob (audio/webm).
 * @param durationMs    Wall-clock or decoded duration to write, in ms.
 * @returns A new Blob with the same MIME type and a populated Duration field.
 *          On any failure, returns the original blob unchanged.
 */
export const fixWebmDuration = async (
  blob: Blob,
  durationMs: number,
): Promise<Blob> => {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return blob;

  try {
    const buffer = new Uint8Array(await blob.arrayBuffer());

    // The first top-level element is the EBML header. We don't care about its
    // contents, just its length so we can skip past it.
    const ebmlHeader = readElement(buffer, 0, buffer.length);
    if (!ebmlHeader) return blob;

    const segment = readElement(buffer, ebmlHeader.contentEnd, buffer.length);
    if (!segment || !idEquals(segment.id, SEGMENT_ID_BYTES)) return blob;

    const info = findChild(buffer, segment, INFO_ID_BYTES);
    if (!info) return blob;

    // Check whether a Duration child already exists with a non-zero value.
    const existingDuration = findChild(buffer, info, DURATION_ID_BYTES);
    if (existingDuration) {
      // Read the float; if already > 0, leave the file alone.
      const view = new DataView(
        buffer.buffer,
        buffer.byteOffset + existingDuration.contentStart,
        Math.min(
          8,
          existingDuration.contentEnd - existingDuration.contentStart,
        ),
      );
      let current = 0;
      try {
        if (view.byteLength === 8) current = view.getFloat64(0, false);
        else if (view.byteLength === 4) current = view.getFloat32(0, false);
      } catch {
        // fall through to overwrite
      }
      if (current > 0) return blob;
    }

    // We're going to splice a fresh Info element with the Duration written in.
    const durationElement = buildDurationElement(durationMs);

    // Build the new Info contents: existing children minus any old Duration,
    // then the new Duration appended.
    const oldInfoContents = buffer.slice(info.contentStart, info.contentEnd);
    let newInfoContents: Uint8Array;
    if (existingDuration) {
      const before = oldInfoContents.slice(
        0,
        existingDuration.idStart - info.contentStart,
      );
      const after = oldInfoContents.slice(
        existingDuration.contentEnd - info.contentStart,
      );
      newInfoContents = new Uint8Array(
        before.length + durationElement.length + after.length,
      );
      newInfoContents.set(before, 0);
      newInfoContents.set(durationElement, before.length);
      newInfoContents.set(after, before.length + durationElement.length);
    } else {
      newInfoContents = new Uint8Array(
        oldInfoContents.length + durationElement.length,
      );
      newInfoContents.set(oldInfoContents, 0);
      newInfoContents.set(durationElement, oldInfoContents.length);
    }

    // Re-encode the Info element header (ID + new size VINT).
    const infoIdBytes = new Uint8Array(INFO_ID_BYTES);
    const newInfoSizeVint = writeVint(newInfoContents.length);
    const newInfoHeader = new Uint8Array(
      infoIdBytes.length + newInfoSizeVint.length,
    );
    newInfoHeader.set(infoIdBytes, 0);
    newInfoHeader.set(newInfoSizeVint, infoIdBytes.length);

    // Splice: keep everything before the original Info element, insert the
    // rebuilt Info, then keep everything after it. Segment uses an unknown-
    // size marker in MediaRecorder output, so its size VINT does not need
    // to be updated. (If it isn't unknown-size we still leave it alone —
    // worst case ffprobe ignores trailing data; the Duration will still be
    // readable from the SegmentInfo header.)
    const head = buffer.slice(0, info.idStart);
    const tail = buffer.slice(info.contentEnd);
    const out = new Uint8Array(
      head.length + newInfoHeader.length + newInfoContents.length + tail.length,
    );
    let offset = 0;
    out.set(head, offset);
    offset += head.length;
    out.set(newInfoHeader, offset);
    offset += newInfoHeader.length;
    out.set(newInfoContents, offset);
    offset += newInfoContents.length;
    out.set(tail, offset);

    return new Blob([out], { type: blob.type || "audio/webm" });
  } catch (err) {
    // Never throw — fall back to the unmodified blob so the upload still
    // happens, even if the patch fails for some unexpected file shape.
    // eslint-disable-next-line no-console
    console.warn("fixWebmDuration: failed to patch, returning original", err);
    return blob;
  }
};

// TimecodeScale is informational here. EBML Duration is expressed in
// TimecodeScale units; MediaRecorder uses the default 1ms scale, so the
// numeric value we write is simply the duration in milliseconds.
export const WEBM_DEFAULT_TIMECODE_SCALE_NS = TIMECODE_SCALE_DEFAULT_NS;
