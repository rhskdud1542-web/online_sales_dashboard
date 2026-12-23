"use client";
import { Line, LineChart, ResponsiveContainer, XAxis, YAxis, CartesianGrid } from "recharts";
import { reportAdvertising, reportWorkRows, type ReportInput, type ReportSource } from "@/lib/operations/report-model";
import { formatWon } from "@/lib/utils";

const money=(value:number|null)=>value===null?'미입력':formatWon(Math.round(value));
const change=(value:number|null)=>value===null?'비교 자료 없음':`${value>0?'+':''}${value.toFixed(1)}%`;
const brief=(value:string,max=65)=>value.length>max?`${value.slice(0,max)}…`:value;
const platformNames:Record<string,string>={naver:'네이버',coupang:'쿠팡',talkstore:'톡스토어',toss:'토스',ebay:'이베이',selfmall:'자사몰'};
function WorkList({rows}:{rows:ReportSource['completed']}){
  return rows.length?<ul className="report-work-list">{rows.map(row=><li key={row.id}><p>{row.title}</p><span>{row.owner?brief(row.owner,15):'담당자 미정'} · {row.due??'기한 미정'} · {{todo:'예정',doing:'진행 중',done:'완료'}[row.status]}</span>{row.description&&<p className="report-work-description">{row.description}</p>}</li>)}</ul>:<p className="report-muted">선택한 업무 없음</p>;
}
function CurrentWorkList({rows,owner}:{rows:ReportSource['completed'];owner:string}){
  const unique=[...new Map(rows.filter(row=>!owner||row.owner===owner).map(row=>[row.id,row])).values()];
  if(!unique.length)return <p className="report-muted">선택한 업무 없음</p>;
  const groups=new Map<string,typeof unique>();
  for(const row of unique){const name=row.owner.trim()||'담당자 미정';groups.set(name,[...(groups.get(name)??[]),row]);}
  return <div className="report-current-work">{[...groups].sort(([a],[b])=>a.localeCompare(b,'ko')).map(([name,tasks])=><section className="report-owner-group" key={name}><h3>{name}</h3><ul className="report-work-list">{tasks.map(row=><li key={row.id} data-task-id={row.id}><p>{row.title}</p><span className={`report-work-status report-work-status-${row.status}`}>{row.status==='doing'?'진행 중':row.status==='done'?'완료':'예정'}</span>{row.description&&<p className="report-work-description">{row.description}</p>}</li>)}</ul></section>)}</div>;
}
export function WeeklyReportDocument({input,source}:{input:ReportInput;source:ReportSource}){
  const ads=reportAdvertising(input);
  const work=reportWorkRows(input,source);
  const profit=source.profit,rateChange=profit&&profit.rate!==null&&profit.previousRate!==null?profit.rate-profit.previousRate:null;
  return <article className="weekly-report" aria-label="온라인 주간 운영 보고서">
    <header className="report-heading"><div className="report-title"><img className="report-brand" src="/brand/hoonjang-logo.png" alt="HOONJANG ONLINE 로고" width={1942} height={809}/><h1>온라인 주간 운영 보고서</h1></div><div className="report-period"><strong>{input.from} ~ {input.to}</strong>{input.owner&&<p>담당자 {input.owner}</p>}</div></header>
    <section className="report-metrics" aria-label="주간 핵심 실적">
      <div><h2>순매출</h2><strong>{money(source.summary.sales)}</strong><p className={source.summary.change===null?'':source.summary.change>0?'report-up':source.summary.change<0?'report-down':''}>전주 대비 {change(source.summary.change)}</p></div>
      <div><h2>{profit?.provisional?'잠정 수익률':'수익률'}</h2><strong>{profit?.rate==null?'-':`${profit.rate.toFixed(1)}%`}</strong><p className={rateChange===null?'':rateChange>0?'report-up':rateChange<0?'report-down':''}>{!profit?'자료 새로 불러오기 필요':rateChange===null?'전주 비교 자료 없음':`전주 대비 ${rateChange>0?'+':''}${rateChange.toFixed(1)}%p${profit.provisional||profit.previousProvisional?' · 잠정':''}`}</p>{profit&&<p>{profit.vatBasis==='included'?'부가세 포함':'부가세 제외'} · 수익분석 기준</p>}</div>
      <div><h2>광고비{!ads.complete&&<span className="report-pending"> 미확인 포함</span>}</h2><strong>{money(ads.spend)}</strong><p>수기 입력 · {ads.complete?'입력 완료':'일부 또는 전체 미입력'}</p></div>
      <div><h2>ROAS</h2><strong>{ads.roas===null?'-':`${ads.roas.toFixed(1)}%`}</strong><p>광고 전환매출 {money(ads.sales)}</p></div>
    </section>
    <section className="report-performance">
      <div><h2>플랫폼별 매출·광고 성과</h2><table><thead><tr><th>플랫폼</th><th>순매출</th><th>전주 대비</th><th>광고비</th><th>ROAS</th></tr></thead><tbody>{source.channels.map(row=>{
        const ad=input.advertising.find(ad=>ad.channel===row.channel),roas=ad?.spend!=null&&ad.spend>0&&ad.sales!==null?ad.sales/ad.spend*100:null;
        return <tr key={row.channel}><td>{platformNames[row.channel]}</td><td>{money(row.sales)}</td><td className={row.change!==null&&row.change>0?'report-up':row.change!==null&&row.change<0?'report-down':''}>{row.change===null?'-':change(row.change)}</td><td>{money(ad?.spend??null)}</td><td>{roas===null?'-':`${roas.toFixed(1)}%`}</td></tr>;
      })}</tbody></table></div>
      <div className="report-trend"><h2>일별 순매출</h2><div className="report-chart"><ResponsiveContainer width="100%" height="100%" initialDimension={{width:420,height:100}}><LineChart data={source.days} margin={{top:5,right:8,left:0,bottom:0}}><CartesianGrid vertical={false} stroke="#e5e7eb"/><XAxis dataKey="date" tickFormatter={date=>String(date).slice(5)} tick={{fontSize:10}} tickLine={false} axisLine={false}/><YAxis width={45} tickFormatter={value=>`${Math.round(Number(value)/10000)}만`} tick={{fontSize:10}} tickLine={false} axisLine={false}/><Line dataKey="sales" stroke="#2563eb" strokeWidth={2} dot={false} isAnimationActive={false}/><Line dataKey="previousSales" stroke="#6b7280" strokeDasharray="4 3" dot={false} isAnimationActive={false}/></LineChart></ResponsiveContainer></div><p className="report-chart-legend">실선: 금주 / 점선: 전주</p><h3>주요 상품 TOP 3</h3><ol className="report-products">{source.products.map((row,index)=><li key={row.name}><span>{index+1}. {brief(row.name,30)}</span><strong>{money(row.sales)}</strong></li>)}{!source.products.length&&<li className="report-muted">조회된 매출 없음</li>}</ol></div>
    </section>
    <section className="report-actions">
      <div><h2>금주 주요 업무</h2><CurrentWorkList rows={work.completed} owner={input.owner}/></div>
      <div><h2>차주 업무 계획</h2><WorkList rows={work.planned}/></div>
      <div><h2>주요 행사</h2>{source.promotions.length?<ul className="report-promotions">{source.promotions.map(row=><li key={row.id} title={row.title}>{platformNames[row.channel]} · {row.title}<span>{row.start.slice(5)}~{row.end.slice(5)} · {row.status}</span></li>)}</ul>:<p className="report-muted">선택한 행사 없음</p>}<h2 className="report-decisions">주요 이슈 및 변동 사항</h2><p className="report-comment">{input.highlights||'작성 내용 없음'}</p><h2 className="report-decisions">주요 협의 사항</h2><p className="report-comment">{input.decisions||'작성 내용 없음'}</p></div>
    </section>
  </article>;
}
