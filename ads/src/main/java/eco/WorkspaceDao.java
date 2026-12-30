package eco;

import java.util.*;
import static eco.ApiError.*;
import static eco.Util.*;

record WorkspaceDao(String role,Map<String,Object> owner,String linkedSite){
    static WorkspaceDao resolve(Dao d,long uid,String role,String requested)throws Exception{
        if(role.equals("ADMIN")){
            permit(requested==null||requested.isBlank());
            return new WorkspaceDao(role,null,"");
        }
        var member=d.one("""
            SELECT m.*,COALESCE((SELECT MAX(org_access) FROM applications a
              WHERE a.uid=? AND a.site=m.site AND a.status='APPROVED'),0) org_access
            FROM members m WHERE (owner_id=? OR site IN
              (SELECT site FROM applications WHERE uid=? AND status='APPROVED')) AND
            """+PublisherSites.ACTIVE,uid,uid,uid);
        permit(member!=null&&role.equals(member.get("kind")));
        var linked=PublisherSites.manages(member,uid)?d.one("""
            SELECT m.* FROM business_links b JOIN members m ON m.site=b.advertiser
            WHERE b.publisher=? AND m.kind='ADVERTISER' AND m.status='ACTIVE'
            """,member.get("site")):null;
        if(requested!=null&&!requested.isBlank()){
            permit(linked!=null&&requested.equals(linked.get("site")));
            return new WorkspaceDao("ADVERTISER",linked,requested);
        }
        return new WorkspaceDao(role,member,linked==null?"":str(linked,"site"));
    }
}
