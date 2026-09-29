import { getStore } from '@netlify/blobs'
import type { Context } from '@netlify/functions'

// PDFチャンク受信 → Netlify Blobsに保存
export default async (req: Request, context: Context) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 })

  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')
  const n = searchParams.get('n')

  if (!id || n === null) return new Response('Bad Request', { status: 400 })

  const data = await req.arrayBuffer()
  const store = getStore({ name: 'pdf-uploads', consistency: 'strong' })
  await store.set(`${id}/${n}`, data)

  return new Response('OK')
}

export const config = { path: '/api/pdf-chunk' }
