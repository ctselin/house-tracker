// The targets are milestones in official schedules, not promised opening dates.
const taipei='https://www.dorts.gov.taipei/News_Content.aspx?n=2A66A485FACB0D5B&s='
const tpe=id=>taipei+id+'&sms=87415A8B9CE81B16'
const ring=tpe('5154D7C19D53C545')
const wanda=tpe('7ABD1B92CDC9BA4D')
const ntpc='https://www.dorts.ntpc.gov.tw/about/route/'
const airport='https://www.motc.gov.tw/ch/app/data/doc?detailNo=1567444953842323456&id=811&module=policy&serno=becb8d2e-f2d4-414e-9e41-5f28f72edd6a&type=s#page=45'
function finish(when,url,note='',scope='路段'){
 return {short:'預計 '+when+'完工',text:scope+'預計 '+when+'完工',url,note}
}
const south=finish('2032 年 4 月',tpe('D19A014FE6112034'),'動物園、政治大學兩站屬 CF670A 標，該標時程晚於南環段原列的 2031 年。','區段標')
const targets={
 'tpe-wanda-1':finish('2027 年底',wanda,'此為一期實質完工目標，通車仍須完成初、履勘。'),
 'tpe-ring-n':finish('2031 年',ring),
 'tpe-ring-s':finish('2031 年',ring,'動物園與政治大學兩站的區段標另列 2032 年 4 月。'),
 'tpe-ring-e':finish('2034 年',ring),
 'NT-LG2':finish('2031 年 9 月',wanda),
 'NT-LBX':finish('2034 年',ntpc+'90V4drGQZqEN'),
 SBXD:finish('2032 年',ntpc+'8l19Zo7NZveD'),
 SBKL1:finish('2033 年',ntpc+'OpLAZgeL26aW'),
 A14infill:{short:'預計 2027 年 12 月通車',text:'預計 2027 年 12 月通車',url:airport,note:'整體計畫預計 2028 年 12 月完成，未單列車站工程完工日。'},
 A23ext:{short:'完工待定',text:'完工日期待修正計畫確認',url:airport,note:'因月臺加長及鐵路地下化調整，交通部將提報修正。桃園市府暫列 2029 年通車。',more:'https://dorts.tycg.gov.tw/cp.aspx?n=23173'}
}
export function forecast(id,code){
 if(id==='tpe-ring-s'&&['Y1','Y1A'].includes(code))return south
 if(id==='tpe-wanda-1'&&code==='LG08A')return finish('2027 年 10 月',tpe('484701C5A9BD8B8F'),'莒光站土建工期與萬大一期全段實質完工（2027 年底）分列。','車站土建')
 const target=targets[id]
 if(['SB14','SB15','SB13','SB34'].includes(code)&&['SBXD','SBKL1'].includes(id)){
  const other=id==='SBXD'?'SBKL1':'SBXD'
  return {...target,note:'同站分線計算。汐東線預計 2032 年完工，基隆捷運一期預計 2033 年完工。',more:targets[other].url}
 }
 return target
}
