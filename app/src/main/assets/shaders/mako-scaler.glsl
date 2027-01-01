// MAKO Scaler for mpv
//
// A port of the MAKO Scaler from MAKO 5.9.0 (https://github.com/eugeniosegala/MAKO),
// engine/mako-render/src/shaders/spatial_scaling.comp, commit 118f9a7.
// Copyright (C) 2025-2026 Eugenio Segala and contributors.
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Changed 2027-01-01: turned from a Vulkan compute shader into an mpv user shader.
// The reconstruction, anti-ringing and sharpening maths are unchanged.
// It runs only when the video is smaller than the screen area it fills.

//!HOOK MAIN
//!BIND HOOKED
//!DESC MAKO Scaler
//!WIDTH OUTPUT.w
//!HEIGHT OUTPUT.h
//!WHEN OUTPUT.w HOOKED.w > OUTPUT.h HOOKED.h > *

// Sharpening, 0.0 to 1.0. MAKO's own default is 0.8.
#define SHARPNESS 0.8

float mako_luma(vec3 color) {
    return dot(color, vec3(0.2126, 0.7152, 0.0722));
}

vec4 sourceTexel(ivec2 coordinate) {
    return HOOKED_tex((vec2(coordinate) + vec2(0.5)) * HOOKED_pt);
}

vec4 filteredSource(vec2 coordinate) {
    return HOOKED_tex(coordinate);
}

vec4 sharpenedCubicWeights(float fraction) {
    float f2 = fraction * fraction;
    float f3 = f2 * fraction;
    // Catmull-Rom uses a tension of 0.5. A higher tension establishes a
    // crisper reconstruction before the separately configurable sharpening
    // pass while the local clamp and anti-ringing logic below bound halos.
    const float reconstructionTension = 0.8;
    return vec4(
        reconstructionTension * (-fraction + 2.0 * f2 - f3),
        1.0 + (reconstructionTension - 3.0) * f2 + (2.0 - reconstructionTension) * f3,
        reconstructionTension * fraction + (3.0 - 2.0 * reconstructionTension) * f2 + (reconstructionTension - 2.0) * f3,
        reconstructionTension * (-f2 + f3)
    );
}

vec4 hook() {
    vec2 sourceSize = HOOKED_size;
    vec2 sourcePosition = HOOKED_pos * sourceSize - vec2(0.5);
    ivec2 sourceBase = ivec2(floor(sourcePosition));
    vec2 fraction = fract(sourcePosition);
    vec4 horizontalWeights = sharpenedCubicWeights(fraction.x);
    vec4 verticalWeights = sharpenedCubicWeights(fraction.y);

    // The two positive inner sharpened-cubic lobes can be folded into one linear
    // sample. The three resulting positions per axis produce the same
    // separable 4x4 reconstruction with nine filtered samples, without a
    // private vec4[16], dynamic indexing, or shader loops.
    vec3 horizontalSampleWeights = vec3(
        horizontalWeights.x,
        horizontalWeights.y + horizontalWeights.z,
        horizontalWeights.w
    );
    vec3 verticalSampleWeights = vec3(
        verticalWeights.x,
        verticalWeights.y + verticalWeights.z,
        verticalWeights.w
    );
    vec2 inverseSourceSize = vec2(1.0) / sourceSize;
    vec3 horizontalSampleCoordinates = (
        vec3(
            float(sourceBase.x - 1),
            float(sourceBase.x) + horizontalWeights.z /
                horizontalSampleWeights.y,
            float(sourceBase.x + 2)
        ) + vec3(0.5)
    ) * inverseSourceSize.x;
    vec3 verticalSampleCoordinates = (
        vec3(
            float(sourceBase.y - 1),
            float(sourceBase.y) + verticalWeights.z /
                verticalSampleWeights.y,
            float(sourceBase.y + 2)
        ) + vec3(0.5)
    ) * inverseSourceSize.y;

    // Pixel coordinates and cubic sample locations retain FP32 precision.
    // The selected arithmetic precision applies to colour reconstruction,
    // anti-ringing, and sharpening; image storage keeps its existing format.
    vec4 reconstructed = filteredSource(vec2(
        horizontalSampleCoordinates.x, verticalSampleCoordinates.x
    )) * float(horizontalSampleWeights.x * verticalSampleWeights.x);
    reconstructed += filteredSource(vec2(
        horizontalSampleCoordinates.y, verticalSampleCoordinates.x
    )) * float(horizontalSampleWeights.y * verticalSampleWeights.x);
    reconstructed += filteredSource(vec2(
        horizontalSampleCoordinates.z, verticalSampleCoordinates.x
    )) * float(horizontalSampleWeights.z * verticalSampleWeights.x);
    reconstructed += filteredSource(vec2(
        horizontalSampleCoordinates.x, verticalSampleCoordinates.y
    )) * float(horizontalSampleWeights.x * verticalSampleWeights.y);
    reconstructed += filteredSource(vec2(
        horizontalSampleCoordinates.y, verticalSampleCoordinates.y
    )) * float(horizontalSampleWeights.y * verticalSampleWeights.y);
    reconstructed += filteredSource(vec2(
        horizontalSampleCoordinates.z, verticalSampleCoordinates.y
    )) * float(horizontalSampleWeights.z * verticalSampleWeights.y);
    reconstructed += filteredSource(vec2(
        horizontalSampleCoordinates.x, verticalSampleCoordinates.z
    )) * float(horizontalSampleWeights.x * verticalSampleWeights.z);
    reconstructed += filteredSource(vec2(
        horizontalSampleCoordinates.y, verticalSampleCoordinates.z
    )) * float(horizontalSampleWeights.y * verticalSampleWeights.z);
    reconstructed += filteredSource(vec2(
        horizontalSampleCoordinates.z, verticalSampleCoordinates.z
    )) * float(horizontalSampleWeights.z * verticalSampleWeights.z);

    ivec2 maximumSourceCoordinate = ivec2(sourceSize) - ivec2(1);
    int centerX0 = clamp(sourceBase.x, 0, maximumSourceCoordinate.x);
    int centerX1 = clamp(sourceBase.x + 1, 0, maximumSourceCoordinate.x);
    int centerY0 = clamp(sourceBase.y, 0, maximumSourceCoordinate.y);
    int centerY1 = clamp(sourceBase.y + 1, 0, maximumSourceCoordinate.y);
    vec4 center00 = sourceTexel(ivec2(centerX0, centerY0));
    vec4 center10 = sourceTexel(ivec2(centerX1, centerY0));
    vec4 center01 = sourceTexel(ivec2(centerX0, centerY1));
    vec4 center11 = sourceTexel(ivec2(centerX1, centerY1));
    vec4 bilinear = mix(
        mix(center00, center10, float(fraction.x)),
        mix(center01, center11, float(fraction.x)),
        float(fraction.y)
    );
    vec4 localMinimum = min(min(center00, center10), min(center01, center11));
    vec4 localMaximum = max(max(center00, center10), max(center01, center11));
    reconstructed = clamp(reconstructed, localMinimum, localMaximum);

    float minimumLuma = min(
        min(mako_luma(center00.rgb), mako_luma(center10.rgb)),
        min(mako_luma(center01.rgb), mako_luma(center11.rgb))
    );
    float maximumLuma = max(
        max(mako_luma(center00.rgb), mako_luma(center10.rgb)),
        max(mako_luma(center01.rgb), mako_luma(center11.rgb))
    );
    float contrast = maximumLuma - minimumLuma;
    float ringingRisk = smoothstep(float(0.06), float(0.30), contrast);
    vec3 baseColor = mix(
        reconstructed.rgb, bilinear.rgb, ringingRisk * float(0.22)
    );

    vec3 localAverage = float(0.25) * (
        center00.rgb + center10.rgb + center01.rgb + center11.rgb
    );
    float horizontalEdge =
        abs(mako_luma(center10.rgb) - mako_luma(center00.rgb)) +
        abs(mako_luma(center11.rgb) - mako_luma(center01.rgb));
    float verticalEdge =
        abs(mako_luma(center01.rgb) - mako_luma(center00.rgb)) +
        abs(mako_luma(center11.rgb) - mako_luma(center10.rgb));
    float edgeDirectionConfidence = abs(horizontalEdge - verticalEdge) /
        (horizontalEdge + verticalEdge + float(0.0001));
    const float sharpeningBaseline = float(3.0);
    float sharpeningGain = sharpeningBaseline * float(SHARPNESS) *
        mix(float(0.18), float(0.32), edgeDirectionConfidence) *
        mix(float(1.0), float(0.55), ringingRisk);
    vec3 sharpened = baseColor + (baseColor - localAverage) * sharpeningGain;

    // Scale the contrast-relative sharpening envelope with the threefold
    // baseline, but never permit the unbounded overshoot that produces bright
    // halos around UI and text.
    vec3 envelope = vec3(sharpeningBaseline * (float(0.02) + contrast * float(0.08)));
    sharpened = clamp(
        sharpened, localMinimum.rgb - envelope, localMaximum.rgb + envelope
    );
    return vec4(clamp(sharpened, 0.0, 1.0), 1.0);
}
