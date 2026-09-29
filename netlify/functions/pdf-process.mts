import { getStore } from '@netlify/blobs'
import type { Context } from '@netlify/functions'
import { PDFParse } from 'pdf-parse'
import { getData as getWorkerDataUrl } from 'pdf-parse/worker'

// Configure pdfjs-dist to use the bundled worker (Node.js data: URL is supported in v18+)
PDFParse.setWorker(getWorkerDataUrl())

export default async (req: Request, context: Context) => {
  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')
  const total = parseInt(searchParams.get('total') || '0')

  if (!id || !total) return new Response('Bad Request', { status: 400 })

  const store = getStore({ name: 'pdf-uploads', consistency: 'strong' })
  const chunks: Uint8Array[] = []

  for (let i = 0; i < total; i++) {
    const blob = await store.get(`${id}/${i}`, { type: 'arrayBuffer' })
    if (!blob) return new Response(`Missing chunk ${i}`, { status: 400 })
    chunks.push(new Uint8Array(blob))
    store.delete(`${id}/${i}`).catch(() => {})
  }

  const totalLen = chunks.reduce((s, c) => s + c.length, 0)
  const combined = new Uint8Array(totalLen)
  let offset = 0
  for (const c of chunks) { combined.set(c, offset); offset += c.length }

  try {
    const parser = new PDFParse({
      data: combined,
      cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.9.155/cmaps/',
      cMapPacked: true,
      useSystemFonts: true,
      isEvalSupported: false,
      verbosity: 0,
    })

    const result = await parser.getText({ includeMarkedContent: true })
    const text = result.text?.trim()

    if (!text) {
      return new Response(JSON.stringify({
        error: 'テキストを抽出できませんでした。このPDFは対応していない形式の可能性があります。'
      }), { status: 422, headers: { 'Content-Type': 'application/json' } })
    }

    return new Response(JSON.stringify({ text }), {
      headers: { 'Content-Type': 'application/json' }
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    })
  }
}

export const config = { path: '/api/pdf-process' }
