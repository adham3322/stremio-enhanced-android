// Makes edges stand out as they did before the film was made small and compressed: adds the difference to a slightly blurred copy, but
// never goes far beyond the brightness right next to a point, so no bright or dark lines appear beside an edge.
// Part of this project, under its licence. The app fills in the two numbers (Upscaler.kt).

//!HOOK MAIN
//!BIND HOOKED
//!SAVE ACROSS
//!COMPONENTS 1
//!DESC sharpening, across
float bright(float x) { return dot(HOOKED_texOff(vec2(x, 0.0)).rgb, vec3(0.2126, 0.7152, 0.0722)); }
vec4 hook() {
    // a Gaussian of 1.3 points, two points at a time
    return vec4(0.30697 * bright(0.0) + 0.32237 * (bright(-1.2916) + bright(1.2916)) + 0.02412 * (bright(-3.1119) + bright(3.1119)), 0.0, 0.0, 1.0);
}

//!HOOK MAIN
//!BIND HOOKED
//!BIND ACROSS
//!DESC sharpening
#define STRENGTH 0.0
#define COMPARE 0
// while comparing, the left half stays as it was. 1: the halves show the same part of the film already. 2: that is done here
float bright(vec4 c) { return dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)); }
vec4 hook() {
    vec2 at = HOOKED_pos;
#if COMPARE == 2
    float quarter = floor(HOOKED_size.x / 4.0) * HOOKED_pt.x;   // in whole points, or both halves get softer
    at.x += at.x < 0.5 ? quarter : -quarter;
    if (abs(HOOKED_pos.x - 0.5) < 0.0008) return vec4(vec3(0.85), 1.0);
#endif
    vec4 c = HOOKED_tex(at);
#if COMPARE > 0
    if (HOOKED_pos.x < 0.5016) return c;
#endif
    vec2 x = vec2(HOOKED_pt.x, 0.0), y = vec2(0.0, HOOKED_pt.y);
    float soft = 0.30697 * ACROSS_tex(at).x + 0.32237 * (ACROSS_tex(at - 1.2916 * y).x + ACROSS_tex(at + 1.2916 * y).x)
        + 0.02412 * (ACROSS_tex(at - 3.1119 * y).x + ACROSS_tex(at + 3.1119 * y).x);
    float here = bright(c), a = bright(HOOKED_tex(at - x)), b = bright(HOOKED_tex(at + x)), d = bright(HOOKED_tex(at - y)), e = bright(HOOKED_tex(at + y));
    float low = min(here, min(min(a, b), min(d, e))), high = max(here, max(max(a, b), max(d, e)));
    c.rgb += clamp(here + STRENGTH * (here - soft), low - 0.023, high + 0.023) - here;
    return c;
}
