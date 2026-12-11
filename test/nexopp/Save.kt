import com.xopp.android.format.Xopp
import java.io.File
fun main(args: Array<String>) {
    val document = File(args[0]).inputStream().use { Xopp.open(it) }
    File(args[1]).outputStream().use { Xopp.save(document, it) }
}
