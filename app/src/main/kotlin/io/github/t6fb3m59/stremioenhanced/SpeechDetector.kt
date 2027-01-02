package io.github.t6fb3m59.stremioenhanced

import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tanh

/**
 * Hears where people talk: Silero VAD 6 (MIT, github.com/snakers4/silero-vad), worked out here from its own weights, so the app
 * needs no library for it. Takes 16 kHz mono, 512 samples (32 ms) at a time.
 */
class SpeechDetector(weights: ByteArray) {
    private val w = tensors(weights)
    private val layers = listOf(Layer("conv1", 129, 128, 1), Layer("conv2", 128, 64, 2), Layer("conv3", 64, 64, 2), Layer("conv4", 64, 128, 1))
    private val fromInput = w.getValue("lstm_cell.weight_ih"); private val inputBias = w.getValue("lstm_cell.bias_ih")
    private val fromState = w.getValue("lstm_cell.weight_hh"); private val stateBias = w.getValue("lstm_cell.bias_hh")
    private val last = w.getValue("final_conv.weight"); private val lastBias = w.getValue("final_conv.bias")[0]
    private val window = FloatArray(FRAME) { (0.5 - 0.5 * cos(2 * PI * it / FRAME)).toFloat() }
    private val turnRe = FloatArray(FRAME / 2) { cos(2 * PI * it / FRAME).toFloat() }
    private val turnIm = FloatArray(FRAME / 2) { -sin(2 * PI * it / FRAME).toFloat() }
    private val re = FloatArray(FRAME); private val im = FloatArray(FRAME)
    private val sound = FloatArray(BEFORE + CHUNK + AFTER)
    private val gates = FloatArray(4 * STATE)
    private var state = FloatArray(STATE); private var cell = FloatArray(STATE)

    fun reset() { state.fill(0f); cell.fill(0f); sound.fill(0f) }

    /** From 0 to 1, how likely someone talks in these 512 samples, from [at] in [samples]. */
    fun next(samples: ShortArray, at: Int = 0): Float {
        System.arraycopy(sound, CHUNK, sound, 0, BEFORE)   // what came just before
        for (i in 0 until CHUNK) sound[BEFORE + i] = samples[at + i] / 32768f
        val end = BEFORE + CHUNK
        for (i in 0 until AFTER) sound[end + i] = sound[end - 2 - i]   // mirrored, as it was trained
        var x = Array((sound.size - FRAME) / HOP + 1) { spectrum(it * HOP) }
        for (layer in layers) x = layer.run(x)
        // a step of the LSTM
        val input = x[0]
        for (g in gates.indices) gates[g] = inputBias[g] + stateBias[g] + dot(fromInput, g * STATE, input) + dot(fromState, g * STATE, state)
        var out = lastBias
        for (i in 0 until STATE) {
            cell[i] = sigmoid(gates[STATE + i]) * cell[i] + sigmoid(gates[i]) * tanh(gates[2 * STATE + i])
            state[i] = sigmoid(gates[3 * STATE + i]) * tanh(cell[i])
            if (state[i] > 0) out += last[i] * state[i]
        }
        return sigmoid(out)
    }

    /** How strong each of 129 pitches is in the 256 samples from [from]. */
    private fun spectrum(from: Int): FloatArray {
        var j = 0
        for (i in 0 until FRAME) {
            re[j] = sound[from + i] * window[i]; im[j] = 0f
            var bit = FRAME shr 1
            while (bit != 0 && j and bit != 0) { j = j xor bit; bit = bit shr 1 }
            j = j or bit
        }
        var half = 1
        while (half < FRAME) {
            val step = FRAME / (2 * half)
            for (block in 0 until FRAME step 2 * half) for (k in 0 until half) {
                val a = block + k; val b = a + half; val c = turnRe[k * step]; val s = turnIm[k * step]
                val r = re[b] * c - im[b] * s; val i = re[b] * s + im[b] * c
                re[b] = re[a] - r; im[b] = im[a] - i; re[a] += r; im[a] += i
            }
            half *= 2
        }
        return FloatArray(FRAME / 2 + 1) { sqrt(re[it] * re[it] + im[it] * im[it]) }
    }

    /** Three moments in, one out, for every [step]th moment. */
    private inner class Layer(name: String, private val from: Int, private val to: Int, private val step: Int) {
        private val bias = w.getValue("$name.bias")
        // the file has the moments innermost: turned around, each is one stretch of memory
        private val weight = w.getValue("$name.weight").let { all -> FloatArray(all.size) { i ->
            val o = i / (3 * from); val k = i / from % 3; val c = i % from
            all[(o * from + c) * 3 + k]
        } }
        fun run(x: Array<FloatArray>) = Array((x.size - 1) / step + 1) { t ->
            FloatArray(to) { o ->
                var sum = bias[o]
                for (k in 0..2) x.getOrNull(t * step + k - 1)?.let { sum += dot(weight, (o * 3 + k) * from, it) }
                if (sum > 0) sum else 0f
            }
        }
    }

    companion object {
        const val RATE = 16000
        const val CHUNK = 512
        private const val BEFORE = 64; private const val AFTER = 64
        private const val FRAME = 256; private const val HOP = 128
        private const val STATE = 128

        private fun sigmoid(x: Float) = 1 / (1 + exp(-x))

        // four sums side by side: the processor can do them at once
        private fun dot(a: FloatArray, from: Int, b: FloatArray): Float {
            var s0 = 0f; var s1 = 0f; var s2 = 0f; var s3 = 0f
            var i = 0; val n = b.size - 3
            while (i < n) {
                s0 += a[from + i] * b[i]; s1 += a[from + i + 1] * b[i + 1]; s2 += a[from + i + 2] * b[i + 2]; s3 += a[from + i + 3] * b[i + 3]
                i += 4
            }
            while (i < b.size) { s0 += a[from + i] * b[i]; i++ }
            return s0 + s1 + s2 + s3
        }

        /** The numbers in a safetensors file, by name: a length, what is where as JSON, and then the numbers. */
        private fun tensors(file: ByteArray): Map<String, FloatArray> {
            val bytes = ByteBuffer.wrap(file).order(ByteOrder.LITTLE_ENDIAN)
            val head = bytes.long.toInt()
            val list = JSONObject(String(file, 8, head, Charsets.UTF_8))
            return list.keys().asSequence().filter { it != "__metadata__" }.associateWith { name ->
                val (from, to) = list.getJSONObject(name).getJSONArray("data_offsets").let { it.getInt(0) to it.getInt(1) }
                bytes.position(8 + head + from)
                FloatArray((to - from) / 4) { bytes.float }
            }
        }
    }
}
