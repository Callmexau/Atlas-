const fs = require('node:fs')
const path = require('node:path')

async function main() {
  const [whisperModulePath, modelPath, language] = process.argv.slice(2)
  if (!whisperModulePath || !modelPath || !['fr', 'en'].includes(language)) {
    throw new Error('Usage: transcribe.cjs <whisper.js> <model.bin> <fr|en>')
  }

  const transcriptParts = []
  const whisperFactory = require(path.resolve(whisperModulePath))
  const whisper = await whisperFactory({
    print: (value) => {
      const line = String(value)
      const match = line.match(
        /^\[\d{2}:\d{2}:\d{2}\.\d{3}\s+-->\s+\d{2}:\d{2}:\d{2}\.\d{3}\]\s*(.*)$/,
      )
      if (match && match[1].trim()) transcriptParts.push(match[1].trim())
    },
    printErr: (value) => process.stderr.write(`${String(value)}\n`),
  })

  const rawAudio = Buffer.concat(await collectStdin())
  if (!rawAudio.length || rawAudio.length % Float32Array.BYTES_PER_ELEMENT !== 0) {
    throw new Error('Audio PCM float32 invalide.')
  }

  const modelData = fs.readFileSync(modelPath)
  whisper.FS_createDataFile('/', 'whisper.bin', modelData, true, true)
  if (!whisper.init('whisper.bin')) throw new Error('Le modèle Whisper n’a pas pu être chargé.')

  const samples = new Float32Array(
    rawAudio.buffer,
    rawAudio.byteOffset,
    rawAudio.byteLength / Float32Array.BYTES_PER_ELEMENT,
  )
  const result = whisper.full_default(samples, language, false)
  whisper.free()
  if (result !== 0) throw new Error('L’inférence Whisper a échoué.')

  process.stdout.write(`${JSON.stringify({ transcript: transcriptParts.join(' ').trim() })}\n`)
}

async function collectStdin() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return chunks
}

main().catch((error) => {
  process.stderr.write(`${error.message || 'Erreur Whisper locale.'}\n`)
  process.exitCode = 1
})
