import { prepareDocument } from './prepare'
import type { DocFile,DocPage } from '../document'

self.addEventListener('message',async(event:MessageEvent<{files:DocFile[];pages:DocPage[]}>)=>{
  try{
    const bytes=await prepareDocument(event.data.files,event.data.pages)
    self.postMessage({bytes},{transfer:[bytes.buffer as ArrayBuffer]})
  }catch(error){
    self.postMessage({error:error instanceof Error?error.message:String(error)})
  }
})
