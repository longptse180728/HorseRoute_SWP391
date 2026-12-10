import { Modal } from '../../components/ui';
export default function DeleteOrderDialog({onClose,onDelete}:{onClose:()=>void;onDelete:()=>void}){
 return <Modal rootClassName="app-confirm-dialog" open centered width={440} title="Xóa đơn nháp?" okText="Xác nhận xóa" cancelText="Giữ lại đơn" okButtonProps={{danger:true}} mask={{closable:false}} onOk={onDelete} onCancel={onClose}>
  <p>Đơn và nội dung đang nhập sẽ bị xóa. Thao tác này không thể hoàn tác.</p>
 </Modal>;
}
