#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#include <windows.h>
#include <objbase.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <d3d11.h>
#include <d3d10.h>

#define NEAR_MS 1000

typedef struct VstackMfDecoder {
    IMFSourceReader *reader;
    /* The first frame, which proved that this reader decodes, until somebody asks for it. */
    IMFSample *first;
    /* When the first frame is shown. A file with frames kept out of order starts late, and Media Foundation
       does not take it away as browsers do. */
    int64_t start;
    uint32_t width;
    uint32_t height;
    uint32_t left;
    uint32_t top;
    int32_t stride;
    int64_t duration_ms;
    float fps;
    uint32_t hw;
    /* Keeps COM for every thread: a video is opened in one and played in another. */
    CO_MTA_USAGE_COOKIE com;
    /* What the last frame that was given shows, or -1. */
    int64_t at_ms;
} VstackMfDecoder;

/* Windows N comes without them, and the program loads them late: calling one that is missing would end it. */
static int installed(void) {
    return LoadLibraryExW(L"mfplat.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32) && LoadLibraryExW(L"mfreadwrite.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
}

/* The size a person sees: codecs work in whole blocks, and what is over it is not picture. */
static void read_size(VstackMfDecoder *dec, IMFMediaType *mt) {
    UINT64 packed = 0;
    UINT32 raw_stride = 0;
    uint32_t coded = 0;
    if (SUCCEEDED(IMFMediaType_GetUINT64(mt, &MF_MT_FRAME_SIZE, &packed))) {
        coded = (uint32_t)(packed >> 32);
        dec->width = coded;
        dec->height = (uint32_t)(packed & 0xFFFFFFFFu);
        dec->left = 0;
        dec->top = 0;
    }
    dec->stride = SUCCEEDED(IMFMediaType_GetUINT32(mt, &MF_MT_DEFAULT_STRIDE, &raw_stride)) ? (int32_t)raw_stride : (int32_t)(coded * 4u);
    MFVideoArea area;
    if (SUCCEEDED(IMFMediaType_GetBlob(mt, &MF_MT_MINIMUM_DISPLAY_APERTURE, (UINT8 *)&area, sizeof(area), NULL))
        && area.Area.cx > 0 && area.Area.cy > 0 && area.OffsetX.value >= 0 && area.OffsetY.value >= 0
        && (uint32_t)area.OffsetX.value + (uint32_t)area.Area.cx <= dec->width
        && (uint32_t)area.OffsetY.value + (uint32_t)area.Area.cy <= dec->height) {
        dec->left = (uint32_t)area.OffsetX.value;
        dec->top = (uint32_t)area.OffsetY.value;
        dec->width = (uint32_t)area.Area.cx;
        dec->height = (uint32_t)area.Area.cy;
    }
}

static float rate_of(IMFMediaType *mt) {
    UINT64 packed = 0;
    if (FAILED(IMFMediaType_GetUINT64(mt, &MF_MT_FRAME_RATE, &packed))) return 0.0f;
    uint32_t num = (uint32_t)(packed >> 32), den = (uint32_t)(packed & 0xFFFFFFFFu);
    return num > 0 && den > 0 ? (float)num / (float)den : 0.0f;
}

/* The graphics card behind DXVA, shared with Media Foundation, or NULL where it decodes no video. */
static IMFDXGIDeviceManager *card(void) {
    ID3D11Device *device = NULL;
    HRESULT hr = D3D11CreateDevice(NULL, D3D_DRIVER_TYPE_HARDWARE, NULL, D3D11_CREATE_DEVICE_VIDEO_SUPPORT | D3D11_CREATE_DEVICE_BGRA_SUPPORT, NULL, 0, D3D11_SDK_VERSION, &device, NULL, NULL);
    if (FAILED(hr) || !device) return NULL;
    ID3D10Multithread *lock = NULL;
    if (SUCCEEDED(ID3D11Device_QueryInterface(device, &IID_ID3D10Multithread, (void **)&lock)) && lock) {
        lock->lpVtbl->SetMultithreadProtected(lock, TRUE);
        lock->lpVtbl->Release(lock);
    }
    IMFDXGIDeviceManager *manager = NULL;
    UINT token = 0;
    if (SUCCEEDED(MFCreateDXGIDeviceManager(&token, &manager)) && FAILED(IMFDXGIDeviceManager_ResetDevice(manager, (IUnknown *)device, token))) {
        IMFDXGIDeviceManager_Release(manager);
        manager = NULL;
    }
    ID3D11Device_Release(device);
    return manager;
}

static int next_sample(VstackMfDecoder *dec, IMFSample **out, int64_t *pts_ms, int *eof);

/* Opens the file with DXVA or without it, and decodes one frame: some drivers only refuse there. */
static int open_reader(VstackMfDecoder *dec, const wchar_t *path, uint32_t hw) {
    IMFDXGIDeviceManager *manager = hw ? card() : NULL;
    if (hw && !manager) return 0;
    IMFAttributes *attrs = NULL;
    IMFSourceReader *reader = NULL;
    HRESULT hr = MFCreateAttributes(&attrs, 3);
    if (SUCCEEDED(hr)) {
        if (manager) {
            IMFAttributes_SetUnknown(attrs, &MF_SOURCE_READER_D3D_MANAGER, (IUnknown *)manager);
            IMFAttributes_SetUINT32(attrs, &MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, TRUE);
            IMFAttributes_SetUINT32(attrs, &MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING, TRUE);
        } else {
            IMFAttributes_SetUINT32(attrs, &MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING, TRUE);
        }
        hr = MFCreateSourceReaderFromURL(path, attrs, &reader);
        IMFAttributes_Release(attrs);
    }
    if (manager) IMFDXGIDeviceManager_Release(manager);
    if (FAILED(hr) || !reader) return 0;

    const DWORD video = (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM;
    IMFMediaType *mt = NULL;
    dec->reader = reader;
    dec->hw = hw;
    dec->fps = 0.0f;
    IMFSourceReader_SetStreamSelection(reader, (DWORD)MF_SOURCE_READER_ALL_STREAMS, FALSE);
    hr = IMFSourceReader_SetStreamSelection(reader, video, TRUE);
    if (SUCCEEDED(hr)) hr = IMFSourceReader_GetNativeMediaType(reader, video, 0, &mt);
    if (SUCCEEDED(hr)) {
        dec->fps = rate_of(mt);
        IMFMediaType_Release(mt);
        mt = NULL;
        hr = MFCreateMediaType(&mt);
    }
    if (SUCCEEDED(hr)) {
        IMFMediaType_SetGUID(mt, &MF_MT_MAJOR_TYPE, &MFMediaType_Video);
        IMFMediaType_SetGUID(mt, &MF_MT_SUBTYPE, &MFVideoFormat_RGB32);
        hr = IMFSourceReader_SetCurrentMediaType(reader, video, NULL, mt);
        IMFMediaType_Release(mt);
        mt = NULL;
    }
    if (SUCCEEDED(hr)) hr = IMFSourceReader_GetCurrentMediaType(reader, video, &mt);
    if (SUCCEEDED(hr)) {
        read_size(dec, mt);
        IMFMediaType_Release(mt);
    }
    int eof = 0;
    int64_t start_ms = 0;
    dec->start = 0;
    if (SUCCEEDED(hr) && dec->width > 0 && dec->height > 0 && next_sample(dec, &dec->first, &start_ms, &eof) && dec->first && SUCCEEDED(IMFSample_GetSampleTime(dec->first, &dec->start))) return 1;
    if (dec->first) IMFSample_Release(dec->first);
    dec->first = NULL;
    IMFSourceReader_Release(reader);
    dec->reader = NULL;
    return 0;
}

static int64_t duration_of(IMFSourceReader *reader) {
    int64_t ms = 0;
    PROPVARIANT var;
    PropVariantInit(&var);
    if (SUCCEEDED(IMFSourceReader_GetPresentationAttribute(reader, (DWORD)MF_SOURCE_READER_MEDIASOURCE, &MF_PD_DURATION, &var))) {
        if (var.vt == VT_UI8) ms = (int64_t)(var.uhVal.QuadPart / 10000ULL);
        PropVariantClear(&var);
    }
    return ms;
}

uint64_t vstack_mf_open(
    const uint8_t *path_utf8,
    uint64_t path_len,
    uint32_t *out_w,
    uint32_t *out_h,
    int64_t *out_duration_ms,
    float *out_fps,
    uint32_t *out_hw
) {
    if (!path_utf8 || path_len == 0 || path_len > 32768) return 0;
    CO_MTA_USAGE_COOKIE com = NULL;
    if (!installed() || FAILED(CoIncrementMTAUsage(&com))) return 0;

    VstackMfDecoder *dec = (VstackMfDecoder *)calloc(1, sizeof(VstackMfDecoder));
    int wide = MultiByteToWideChar(CP_UTF8, 0, (const char *)path_utf8, (int)path_len, NULL, 0);
    wchar_t *path = wide > 0 ? (wchar_t *)calloc((size_t)wide + 1u, sizeof(wchar_t)) : NULL;
    int started = dec && path && SUCCEEDED(MFStartup(MF_VERSION, MFSTARTUP_LITE));
    int good = 0;
    if (started) {
        MultiByteToWideChar(CP_UTF8, 0, (const char *)path_utf8, (int)path_len, path, wide);
        good = open_reader(dec, path, 1) || open_reader(dec, path, 0);
    }
    free(path);
    if (!good) {
        free(dec);
        if (started) MFShutdown();
        CoDecrementMTAUsage(com);
        return 0;
    }
    dec->duration_ms = duration_of(dec->reader);
    dec->com = com;
    dec->at_ms = -1;
    if (out_w) *out_w = dec->width;
    if (out_h) *out_h = dec->height;
    if (out_duration_ms) *out_duration_ms = dec->duration_ms;
    if (out_fps) *out_fps = dec->fps;
    if (out_hw) *out_hw = dec->hw;
    return (uint64_t)(uintptr_t)dec;
}

/* `scan0` is the upper row, and `pitch` is negative in a frame kept bottom up. */
static void copy_rows(const VstackMfDecoder *dec, const BYTE *scan0, LONG pitch, uint8_t *rgba_out) {
    for (uint32_t y = 0; y < dec->height; y++) {
        const uint32_t *restrict src = (const uint32_t *)(const void *)(scan0 + (ptrdiff_t)(y + dec->top) * pitch) + dec->left;
        uint32_t *restrict dst = (uint32_t *)(void *)(rgba_out + (size_t)y * dec->width * 4u);
        for (uint32_t x = 0; x < dec->width; x++) {
            uint32_t v = src[x];
            dst[x] = 0xFF000000u | (v & 0x0000FF00u) | ((v >> 16) & 0xFFu) | ((v & 0xFFu) << 16);
        }
    }
}

static int copy_sample(VstackMfDecoder *dec, IMFSample *sample, uint8_t *rgba_out, uint64_t rgba_cap) {
    if (!rgba_out || rgba_cap < (uint64_t)dec->width * dec->height * 4ULL) return 0;
    IMFMediaBuffer *buf = NULL;
    if (FAILED(IMFSample_ConvertToContiguousBuffer(sample, &buf)) || !buf) return 0;
    int good = 0;
    BYTE *src = NULL;
    IMF2DBuffer *flat = NULL;
    if (SUCCEEDED(IMFMediaBuffer_QueryInterface(buf, &IID_IMF2DBuffer, (void **)&flat)) && flat) {
        LONG pitch = 0;
        if (SUCCEEDED(IMF2DBuffer_Lock2D(flat, &src, &pitch)) && src) {
            copy_rows(dec, src, pitch, rgba_out);
            IMF2DBuffer_Unlock2D(flat);
            good = 1;
        }
        IMF2DBuffer_Release(flat);
    } else {
        DWORD len = 0;
        if (SUCCEEDED(IMFMediaBuffer_Lock(buf, &src, NULL, &len)) && src) {
            LONG pitch = dec->stride;
            uint64_t row = (uint64_t)(pitch < 0 ? -(int64_t)pitch : pitch), rows = (uint64_t)dec->top + dec->height;
            if (row >= ((uint64_t)dec->left + dec->width) * 4u && row * rows <= len) {
                copy_rows(dec, pitch < 0 ? src + (len / row - 1u) * row : src, pitch, rgba_out);
                good = 1;
            }
            IMFMediaBuffer_Unlock(buf);
        }
    }
    IMFMediaBuffer_Release(buf);
    return good;
}

/* The next decoded frame, still where the decoder left it. */
static int next_sample(VstackMfDecoder *dec, IMFSample **out, int64_t *pts_ms, int *eof) {
    *out = NULL;
    *eof = 0;
    if (dec->first) {
        *out = dec->first;
        *pts_ms = 0;
        dec->first = NULL;
        return 1;
    }
    for (;;) {
        DWORD stream = 0, flags = 0;
        LONGLONG ts = 0;
        IMFSample *sample = NULL;
        if (FAILED(IMFSourceReader_ReadSample(dec->reader, (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, 0, &stream, &flags, &ts, &sample))) return 0;
        if (flags & MF_SOURCE_READERF_ERROR) {
            if (sample) IMFSample_Release(sample);
            return 0;
        }
        if (flags & MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED) {
            IMFMediaType *mt = NULL;
            if (SUCCEEDED(IMFSourceReader_GetCurrentMediaType(dec->reader, (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM, &mt)) && mt) {
                read_size(dec, mt);
                IMFMediaType_Release(mt);
            }
        }
        if (sample) {
            *out = sample;
            *pts_ms = (int64_t)((ts - dec->start + 5000LL) / 10000LL);
            return 1;
        }
        if (flags & MF_SOURCE_READERF_ENDOFSTREAM) {
            *eof = 1;
            return 1;
        }
    }
}

static int32_t give(VstackMfDecoder *dec, IMFSample *sample, int64_t pts_ms, uint8_t *rgba_out, uint64_t rgba_cap, uint32_t *out_w, uint32_t *out_h, int64_t *out_pts_ms) {
    int good = copy_sample(dec, sample, rgba_out, rgba_cap);
    IMFSample_Release(sample);
    if (out_w) *out_w = dec->width;
    if (out_h) *out_h = dec->height;
    if (out_pts_ms) *out_pts_ms = pts_ms;
    dec->at_ms = pts_ms;
    return good;
}

int32_t vstack_mf_read_frame(
    uint64_t handle,
    uint8_t *rgba_out,
    uint64_t rgba_cap,
    uint32_t *out_w,
    uint32_t *out_h,
    int64_t *out_pts_ms,
    int32_t *out_eof
) {
    if (!handle) return 0;
    VstackMfDecoder *dec = (VstackMfDecoder *)(uintptr_t)handle;
    IMFSample *sample = NULL;
    int64_t pts = 0;
    int eof = 0;
    if (!next_sample(dec, &sample, &pts, &eof)) return 0;
    if (out_eof) *out_eof = eof;
    return eof ? 1 : give(dec, sample, pts, rgba_out, rgba_cap, out_w, out_h, out_pts_ms);
}

int32_t vstack_mf_seek_ms(
    uint64_t handle,
    int64_t target_ms,
    uint8_t *rgba_out,
    uint64_t rgba_cap,
    uint32_t *out_w,
    uint32_t *out_h,
    int64_t *out_pts_ms,
    int32_t *out_eof
) {
    if (!handle) return 0;
    VstackMfDecoder *dec = (VstackMfDecoder *)(uintptr_t)handle;
    if (out_eof) *out_eof = 0;
    if (target_ms < 0) target_ms = 0;
    if (dec->duration_ms > 0 && target_ms > dec->duration_ms) target_ms = dec->duration_ms;
    int64_t half = dec->fps > 0.1f ? (int64_t)(500.0f / dec->fps) : 16;
    /* A little ahead is nearer from here than from the key frame before it. */
    int onward = dec->at_ms >= 0 && target_ms > dec->at_ms + half && target_ms - dec->at_ms < NEAR_MS;
    if (dec->first && !onward) {
        IMFSample_Release(dec->first);
        dec->first = NULL;
    }

    PROPVARIANT pos;
    PropVariantInit(&pos);
    pos.vt = VT_I8;
    pos.hVal.QuadPart = target_ms * 10000LL + dec->start;
    /* It refuses what is after the end, where the last frames of a file that starts late are. */
    if (dec->duration_ms > 0 && pos.hVal.QuadPart >= dec->duration_ms * 10000LL) pos.hVal.QuadPart = dec->duration_ms * 10000LL - 1;
    if (!onward && FAILED(IMFSourceReader_SetCurrentPosition(dec->reader, &GUID_NULL, &pos))) return 0;

    /* The reader goes back to a key frame. Those up to the one asked for are decoded and never copied. */
    IMFSample *last = NULL;
    int64_t last_pts = 0;
    for (;;) {
        IMFSample *sample = NULL;
        int64_t pts = 0;
        int eof = 0;
        if (!next_sample(dec, &sample, &pts, &eof)) {
            if (last) IMFSample_Release(last);
            return 0;
        }
        if (eof) {
            if (last) break;
            if (out_eof) *out_eof = 1;
            return 1;
        }
        if (last) IMFSample_Release(last);
        last = sample;
        last_pts = pts;
        if (pts + half >= target_ms) break;
    }
    return give(dec, last, last_pts, rgba_out, rgba_cap, out_w, out_h, out_pts_ms);
}

void vstack_mf_close(uint64_t handle) {
    if (!handle) return;
    VstackMfDecoder *dec = (VstackMfDecoder *)(uintptr_t)handle;
    CO_MTA_USAGE_COOKIE com = dec->com;
    if (dec->first) IMFSample_Release(dec->first);
    if (dec->reader) IMFSourceReader_Release(dec->reader);
    free(dec);
    MFShutdown();
    CoDecrementMTAUsage(com);
}


#else
uint64_t vstack_mf_open(const uint8_t *p, uint64_t l, uint32_t *w, uint32_t *h, int64_t *d, float *f, uint32_t *hw) {
    (void)p; (void)l; (void)w; (void)h; (void)d; (void)f; (void)hw;
    return 0;
}
int32_t vstack_mf_read_frame(uint64_t h, uint8_t *o, uint64_t c, uint32_t *w, uint32_t *ht, int64_t *pts, int32_t *eof) {
    (void)h; (void)o; (void)c; (void)w; (void)ht; (void)pts; (void)eof;
    return 0;
}
int32_t vstack_mf_seek_ms(uint64_t h, int64_t t, uint8_t *o, uint64_t c, uint32_t *w, uint32_t *ht, int64_t *pts, int32_t *eof) {
    (void)h; (void)t; (void)o; (void)c; (void)w; (void)ht; (void)pts; (void)eof;
    return 0;
}
void vstack_mf_close(uint64_t h) { (void)h; }
#endif
