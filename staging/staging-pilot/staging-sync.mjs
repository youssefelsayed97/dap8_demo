// Pass an authenticated Supabase client. Never use a service key in the browser.
export function stagingSync(client) {
  async function action(op,cart,stage,slot) {
    const {data,error}=await client.rpc('staging_action',{
      op,w:Number(cart.wave),r:cart.route.replace(/^CA_/,''),n:cart.number,
      barcode:cart.id,floor_code:stage,position_no:slot
    })
    if(error) throw error
    return data
  }
  async function reserve(cart,choose,reload) {
    for(let i=0;i<5;i++){
      const target=choose(cart)
      if(!target.ok&&!target.wait) throw Error(target.why)
      try {
        return await action('reserve',cart,target.ok?target.code:null,target.ok?(target.slot||cart.number):null)
      } catch(error) {
        if(error.code!=='23505'||!error.message.includes('staging_live_slot')) throw error
        await reload()
      }
    }
    throw Error('Floor changed. Refresh and retry.')
  }
  function watch(render,report) {
    let closed=false,seq=0
    async function reload(){
      const ticket=++seq
      const {data,error}=await client.from('staging_carts').select('*').order('queued_at')
      if(error) throw error
      if(!closed&&ticket===seq)render(data)
    }
    const refresh=()=>reload().catch(report)
    const channel=client.channel('staging-floor').on('postgres_changes',
      {event:'*',schema:'public',table:'staging_carts'},refresh)
      .subscribe(status=>{
        if(status==='SUBSCRIBED')refresh()
        else if(!closed)report(Error(status))
      })
    return {reload,close(){closed=true;return client.removeChannel(channel)}}
  }
  return {action,reserve,watch}
}
