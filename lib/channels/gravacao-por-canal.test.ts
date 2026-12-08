// @vitest-environment node
/** Quem sabe mostrar "gravando áudio…" (`signalRecording`), e quem não. */
import { describe, expect, it } from "vitest";

import { getAdapter } from "@/lib/channels";

describe("signalRecording por canal", () => {
  it("o WAHA sabe sinalizar gravação; canal intermediado não", () => {
    expect(getAdapter("waha").signalRecording).toBeTypeOf("function");
    expect(getAdapter("zernio").signalRecording).toBeUndefined();
  });
});
