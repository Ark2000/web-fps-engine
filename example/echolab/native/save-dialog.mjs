import ffi from 'koffi'
// Win64 OPENFILENAMEW. All buffers remain owned by this call.
export function chooseSave(write,folder) {
  const lib=ffi.load('comdlg32.dll')
  const choose=lib.func('__stdcall',write?'GetSaveFileNameW':'GetOpenFileNameW','int',['void *'])
  const args=Buffer.alloc(152)
  const file=Buffer.alloc(32768*2)
  if(write)file.write('EchoLab-07-'+new Date().toISOString().slice(0,19).replaceAll(':','-')+'.json','utf16le')
  const filter=Buffer.from('Echo Lab (*.json)\0*.json\0\0','utf16le')
  const home=Buffer.from(folder+'\0','utf16le'),ext=Buffer.from('json\0','utf16le')
  args.writeUInt32LE(args.length,0)
  args.writeBigUInt64LE(ffi.address(filter),24)
  args.writeUInt32LE(1,44)
  args.writeBigUInt64LE(ffi.address(file),48)
  args.writeUInt32LE(file.length/2,56)
  args.writeBigUInt64LE(ffi.address(home),80)
  args.writeUInt32LE(0x80000|0x800|8|(write?2:0x1000),96)
  args.writeBigUInt64LE(ffi.address(ext),104)
  if(!choose(args))return null
  return file.toString('utf16le').split('\0')[0]
}
