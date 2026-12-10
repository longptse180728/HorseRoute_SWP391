import { Modal } from '../../components/ui';

export default function SaveOrderDialog({onAnswer}:{onAnswer:(save:boolean)=>void}) {
  return <Modal rootClassName="app-confirm-dialog"
    open
    centered
    width={440}
    title="Bạn có thay đổi chưa lưu"
    okText="Bỏ thay đổi và tiếp tục"
    cancelText="Tiếp tục chỉnh sửa"
    okButtonProps={{danger:true}}
    mask={{closable:false}}
    onOk={()=>onAnswer(true)}
    onCancel={()=>onAnswer(false)}
  >
    <p><strong>Bỏ thay đổi và tiếp tục?</strong><br/>Nội dung chưa lưu sẽ bị mất. Bản nháp đã lưu trước đó vẫn được giữ nguyên.</p>
  </Modal>;
}
