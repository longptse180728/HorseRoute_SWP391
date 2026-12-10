import {useCallback,useEffect,useRef,useState} from 'react';
import {Dialog as ModalDialog} from './ui/Dialog';
import {Button} from './ui/Button';
type Options={message:string;title?:string;confirmLabel?:string;notice?:boolean};
function Dialog({options,answer}:{options:Options;answer:(value:boolean)=>void}){
 return <ModalDialog title={options.title||(options.notice?'Vui lòng kiểm tra':'Bạn muốn tiếp tục?')} onClose={()=>answer(false)}>
  <p style={{whiteSpace:'pre-line'}}>{options.message}</p>
  <div className="hr-dialog__actions hr-action-group">
   {!options.notice&&<Button variant="secondary" onClick={()=>answer(false)}>Ở lại</Button>}
   <Button variant="primary" onClick={()=>answer(true)}>{options.confirmLabel||(options.notice?'Đã hiểu':'Tiếp tục')}</Button>
  </div>
 </ModalDialog>;
}
export function useConfirmDialog(){
 const [options,setOptions]=useState<Options|null>(null);
 const pending=useRef<((value:boolean)=>void)|null>(null);
 const ask=useCallback((message:string,extra:Omit<Options,'message'>={})=>{
  if(pending.current)return Promise.resolve(false);
  return new Promise<boolean>(resolve=>{pending.current=resolve;setOptions({message,...extra});});
 },[]);
 const answer=useCallback((value:boolean)=>{pending.current?.(value);pending.current=null;setOptions(null);},[]);
 useEffect(()=>()=>{pending.current?.(false);pending.current=null;},[]);
 return {ask,dialog:options?<Dialog options={options} answer={answer}/>:null};
}
